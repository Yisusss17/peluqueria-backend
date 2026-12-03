-- ============================================================================
-- ACTUALIZACIÓN DE TABLA CLIENTS (Según lógica de negocio: Cédula del dueño)
-- Ejecuta este archivo en pgAdmin o psql antes de usar los endpoints de clientes.
-- ============================================================================

ALTER TABLE clients
ADD COLUMN IF NOT EXISTS identification VARCHAR(15);

-- Agrega restricción de unicidad para evitar dos clientes con la misma cédula
-- (Si ya existe la restricción, puedes omitir estas líneas)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'clients_identification_unique'
  ) THEN
    ALTER TABLE clients
    ADD CONSTRAINT clients_identification_unique UNIQUE (identification);
  END IF;
END $$;
