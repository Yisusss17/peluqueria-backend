// Middleware para validar req.body contra un esquema de Zod antes de entrar al controlador
export const validateBody = (schema) => {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body ?? {});

    if (!parsed.success) {
      return res.status(400).json({
        message: 'Datos de entrada inválidos',
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.') || 'body',
          message: issue.message,
        })),
      });
    }

    // Reemplaza req.body con los datos ya limpiados y transformados por Zod
    req.body = parsed.data;
    next();
  };
};

// Middleware para verificar que el parámetro :id de la URL sea un número entero positivo
export const validateIdParam = (paramName = 'id') => {
  return (req, res, next) => {
    const id = Number(req.params[paramName]);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        message: `El parámetro '${paramName}' debe ser un número entero positivo.`,
      });
    }
    next();
  };
};
