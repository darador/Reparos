-- ========================================================
-- MIGRACIÓN: AGREGAR COLUMNA f_certif_hub A public.mop_ctos
-- Columna V del Excel MOP ("F Certif. HUB"), presente en las 5 pestañas.
-- ========================================================

ALTER TABLE public.mop_ctos
ADD COLUMN IF NOT EXISTS f_certif_hub TEXT;

COMMENT ON COLUMN public.mop_ctos.f_certif_hub IS 'Fecha o valor importado desde la columna V (F Certif. HUB) de las pestañas del Excel MOP.';
