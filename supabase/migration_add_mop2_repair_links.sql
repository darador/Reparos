-- ========================================================
-- MIGRACIÓN: PENDIENTE MOP 2.0 — RELACIÓN N:M REPAROS <-> CTOs
-- Agrega la tabla intermedia repair_cto_links y funciones
-- transaccionales (RPC) sin modificar tablas existentes.
-- ========================================================

-- 1. TABLA INTERMEDIA MUCHOS A MUCHOS: repair_cto_links
CREATE TABLE IF NOT EXISTS public.repair_cto_links (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    repair_id UUID NOT NULL REFERENCES public.repairs(id) ON DELETE CASCADE,
    mop_cto_id UUID NOT NULL REFERENCES public.mop_ctos(id) ON DELETE CASCADE,
    link_type TEXT NOT NULL DEFAULT 'individual' CHECK (link_type IN ('individual', 'masiva', 'manual')),
    linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    linked_by TEXT NOT NULL DEFAULT 'Usuario Sistema',
    CONSTRAINT uq_repair_cto_link UNIQUE (repair_id, mop_cto_id)
);

-- ÍNDICES BIDIRECCIONALES (CTO -> Reparos y Reparo -> CTOs)
CREATE INDEX IF NOT EXISTS idx_repair_cto_links_cto_id ON public.repair_cto_links(mop_cto_id);
CREATE INDEX IF NOT EXISTS idx_repair_cto_links_repair_id ON public.repair_cto_links(repair_id);
CREATE INDEX IF NOT EXISTS idx_repair_cto_links_linked_at ON public.repair_cto_links(linked_at DESC);

COMMENT ON TABLE public.repair_cto_links IS 'Relación N:M entre reparos del módulo Reparos y CTOs importadas en mop_ctos (Pendiente MOP 2.0).';
COMMENT ON COLUMN public.repair_cto_links.link_type IS 'Tipo de vinculación: individual, masiva o manual (asociación explícita de reparo existente/histórico).';

-- 2. FUNCIÓN TRANSACCIONAL: CREAR REPARO (INDIVIDUAL O MASIVO) Y VINCULAR CTOs
-- Garantiza atomicidad completa: si falla cualquier paso, PostgreSQL revierte toda la operación.
CREATE OR REPLACE FUNCTION public.create_repair_with_cto_links(
    p_cto_ids UUID[],
    p_repair_type_id UUID,
    p_description TEXT,
    p_created_by TEXT DEFAULT 'Usuario Sistema',
    p_link_type TEXT DEFAULT 'individual'
)
RETURNS TABLE (
    repair_id UUID,
    project_id UUID,
    linked_count INT
)
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
    v_unique_cto_ids UUID[];
    v_requested_count INT;
    v_found_count INT;
    v_distinct_projects INT;
    v_sigest TEXT;
    v_poligono TEXT;
    v_central TEXT;
    v_project_id UUID;
    v_pending_status_id UUID;
    v_valid_type_id UUID;
    v_repair_id UUID;
    v_linked_count INT;
    v_now TIMESTAMPTZ := NOW();
    v_clean_desc TEXT;
    v_clean_user TEXT;
    v_event_notes TEXT;
BEGIN
    v_clean_desc := trim(coalesce(p_description, ''));
    v_clean_user := coalesce(nullif(trim(p_created_by), ''), 'Usuario Sistema');

    IF v_clean_desc = '' THEN
        RAISE EXCEPTION 'La observación del reparo es obligatoria.';
    END IF;

    IF p_link_type NOT IN ('individual', 'masiva') THEN
        RAISE EXCEPTION 'Tipo de vinculación inválido: %', p_link_type;
    END IF;

    IF p_cto_ids IS NULL OR array_length(p_cto_ids, 1) IS NULL OR array_length(p_cto_ids, 1) = 0 THEN
        RAISE EXCEPTION 'Debe seleccionar al menos una CTO para crear el reparo.';
    END IF;

    -- Deduplicar IDs recibidos
    SELECT array_agg(DISTINCT x) INTO v_unique_cto_ids FROM unnest(p_cto_ids) AS x;
    v_requested_count := array_length(v_unique_cto_ids, 1);

    IF p_link_type = 'individual' AND v_requested_count <> 1 THEN
        RAISE EXCEPTION 'Una creación individual debe corresponder exactamente a una CTO.';
    END IF;

    -- Validar que todas las CTOs existan y pertenezcan al mismo SIGEST + Polígono
    SELECT
        COUNT(*),
        COUNT(DISTINCT (upper(trim(c.sigest)), upper(trim(c.poligono)))),
        MIN(trim(c.sigest)),
        MIN(trim(c.poligono)),
        MIN(NULLIF(trim(c.central), ''))
    INTO
        v_found_count,
        v_distinct_projects,
        v_sigest,
        v_poligono,
        v_central
    FROM public.mop_ctos c
    WHERE c.id = ANY(v_unique_cto_ids);

    IF v_found_count <> v_requested_count THEN
        RAISE EXCEPTION 'Una o más CTOs seleccionadas no existen en la base de datos.';
    END IF;

    IF v_distinct_projects <> 1 THEN
        RAISE EXCEPTION 'Todas las CTOs de un mismo reparo deben pertenecer al mismo SIGEST y Polígono.';
    END IF;

    -- Validar tipo de reparo contra el catálogo oficial existente
    IF p_repair_type_id IS NULL THEN
        RAISE EXCEPTION 'Debe seleccionar un tipo de reparo del catálogo.';
    END IF;

    SELECT rt.id INTO v_valid_type_id
    FROM public.repair_types rt
    WHERE rt.id = p_repair_type_id
    LIMIT 1;

    IF v_valid_type_id IS NULL THEN
        RAISE EXCEPTION 'El tipo de reparo seleccionado no existe en el catálogo.';
    END IF;

    -- Resolver estado inicial PENDIENTE del catálogo existente
    SELECT rs.id INTO v_pending_status_id
    FROM public.repair_statuses rs
    WHERE upper(trim(rs.name)) = 'PENDIENTE' OR rs.category = 'pending'
    ORDER BY rs.order_index ASC
    LIMIT 1;

    IF v_pending_status_id IS NULL THEN
        RAISE EXCEPTION 'No se encontró el estado inicial PENDIENTE en repair_statuses.';
    END IF;

    -- Resolver o crear proyecto en public.projects por (sigest, poligono)
    SELECT p.id INTO v_project_id
    FROM public.projects p
    WHERE lower(trim(p.sigest)) = lower(trim(v_sigest))
      AND lower(trim(p.poligono)) = lower(trim(v_poligono))
    LIMIT 1;

    IF v_project_id IS NULL THEN
        INSERT INTO public.projects (
            sigest,
            poligono,
            central,
            titulo,
            ctos_count,
            alimentacion,
            situacion_operativa,
            created_at,
            updated_at,
            created_by
        ) VALUES (
            v_sigest,
            v_poligono,
            CASE WHEN v_central IS NOT NULL THEN upper(v_central) ELSE NULL END,
            'Proyecto ' || v_sigest || '/' || v_poligono,
            0,
            'NO',
            'En ejecución',
            v_now,
            v_now,
            v_clean_user
        )
        RETURNING id INTO v_project_id;
    END IF;

    -- Insertar un único reparo en la tabla oficial public.repairs
    -- Reglas confirmadas:
    --   * description = observación ingresada (visible en listado y ficha de Reparos)
    --   * observaciones = NULL (evita duplicación)
    --   * solicitante = NULL (no guarda Responsable CTO)
    --   * current_responsible_id = NULL (se asigna desde el módulo Reparos)
    INSERT INTO public.repairs (
        project_id,
        repair_type_id,
        description,
        priority,
        solicitante,
        current_responsible_id,
        current_status_id,
        fecha_informado,
        fecha_compromiso,
        observaciones,
        created_at,
        updated_at,
        created_by
    ) VALUES (
        v_project_id,
        v_valid_type_id,
        v_clean_desc,
        'Normal',
        NULL,
        NULL,
        v_pending_status_id,
        v_now,
        NULL,
        NULL,
        v_now,
        v_now,
        v_clean_user
    )
    RETURNING id INTO v_repair_id;

    -- Registrar evento inicial en repair_events (mantiene consistencia con módulo Reparos)
    IF p_link_type = 'masiva' THEN
        v_event_notes := 'Reparo masivo registrado desde Pendiente MOP 2.0 (' || v_requested_count || ' CTOs vinculadas).';
    ELSE
        v_event_notes := 'Reparo individual registrado desde Pendiente MOP 2.0.';
    END IF;

    INSERT INTO public.repair_events (
        repair_id,
        event_type,
        previous_responsible_id,
        new_responsible_id,
        previous_status_id,
        new_status_id,
        notes,
        created_at,
        created_by
    ) VALUES (
        v_repair_id,
        'creation',
        NULL,
        NULL,
        NULL,
        v_pending_status_id,
        v_event_notes,
        v_now,
        v_clean_user
    );

    -- Insertar relaciones N:M en repair_cto_links
    INSERT INTO public.repair_cto_links (
        repair_id,
        mop_cto_id,
        link_type,
        linked_at,
        linked_by
    )
    SELECT
        v_repair_id,
        cto_uuid,
        p_link_type,
        v_now,
        v_clean_user
    FROM unnest(v_unique_cto_ids) AS cto_uuid
    ON CONFLICT ON CONSTRAINT uq_repair_cto_link DO NOTHING;

    GET DIAGNOSTICS v_linked_count = ROW_COUNT;

    RETURN QUERY SELECT v_repair_id, v_project_id, v_linked_count;
END;
$$;

-- 3. FUNCIÓN TRANSACCIONAL: VINCULAR REPARO EXISTENTE / HISTÓRICO A UNA O VARIAS CTOs
CREATE OR REPLACE FUNCTION public.link_existing_repair_to_ctos(
    p_repair_id UUID,
    p_cto_ids UUID[],
    p_linked_by TEXT DEFAULT 'Usuario Sistema',
    p_link_type TEXT DEFAULT 'manual'
)
RETURNS TABLE (
    inserted_count INT,
    total_links INT
)
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
    v_unique_cto_ids UUID[];
    v_requested_count INT;
    v_found_count INT;
    v_repair_exists BOOLEAN;
    v_inserted INT;
    v_total INT;
    v_clean_user TEXT;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    v_clean_user := coalesce(nullif(trim(p_linked_by), ''), 'Usuario Sistema');

    IF p_repair_id IS NULL THEN
        RAISE EXCEPTION 'Debe especificar un ID de reparo válido.';
    END IF;

    IF p_link_type NOT IN ('individual', 'masiva', 'manual') THEN
        RAISE EXCEPTION 'Tipo de vinculación inválido: %', p_link_type;
    END IF;

    IF p_cto_ids IS NULL OR array_length(p_cto_ids, 1) IS NULL OR array_length(p_cto_ids, 1) = 0 THEN
        RAISE EXCEPTION 'Debe seleccionar al menos una CTO para vincular.';
    END IF;

    SELECT EXISTS(SELECT 1 FROM public.repairs r WHERE r.id = p_repair_id) INTO v_repair_exists;
    IF NOT v_repair_exists THEN
        RAISE EXCEPTION 'El reparo seleccionado no existe.';
    END IF;

    SELECT array_agg(DISTINCT x) INTO v_unique_cto_ids FROM unnest(p_cto_ids) AS x;
    v_requested_count := array_length(v_unique_cto_ids, 1);

    SELECT COUNT(*) INTO v_found_count
    FROM public.mop_ctos c
    WHERE c.id = ANY(v_unique_cto_ids);

    IF v_found_count <> v_requested_count THEN
        RAISE EXCEPTION 'Una o más CTOs seleccionadas no existen en la base de datos.';
    END IF;

    INSERT INTO public.repair_cto_links (
        repair_id,
        mop_cto_id,
        link_type,
        linked_at,
        linked_by
    )
    SELECT
        p_repair_id,
        cto_uuid,
        p_link_type,
        v_now,
        v_clean_user
    FROM unnest(v_unique_cto_ids) AS cto_uuid
    ON CONFLICT ON CONSTRAINT uq_repair_cto_link DO NOTHING;

    GET DIAGNOSTICS v_inserted = ROW_COUNT;

    SELECT COUNT(*)::INT INTO v_total
    FROM public.repair_cto_links l
    WHERE l.repair_id = p_repair_id;

    RETURN QUERY SELECT v_inserted, v_total;
END;
$$;
