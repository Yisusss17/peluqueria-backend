import jwt from 'jsonwebtoken';

// Middleware 1: Verifica que el usuario envíe un Token JWT válido en el header Authorization
export const verifyToken = (req, res, next) => {
  const authHeader = req.headers['authorization']; // Formato: "Bearer eyJhbGci..."
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Acceso denegado. Token requerido.' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // Guardamos { user_id, role, groomer_id } en la petición
    next(); // Continúa hacia el siguiente middleware o controlador
  } catch (error) {
    return res.status(403).json({ message: 'Token inválido o expirado.' });
  }
};

// Middleware 2: Verifica que el rol del usuario autenticado tenga permiso (ej. 'Admin' o 'Groomer')
export const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'No tienes permisos para esta acción.' });
    }
    next();
  };
};
