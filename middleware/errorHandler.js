function notFound(req, res, next) {
  res.status(404);
  next(Object.assign(new Error(`Route not found: ${req.method} ${req.originalUrl}`), { statusCode: 404 }));
}

function errorHandler(err, req, res, _next) {
  let status = err.statusCode || err.status || res.statusCode || 500;
  let message = err.message || 'Internal server error.';
  if (err.name === 'ValidationError') {
    status = 400;
    message = Object.values(err.errors).map((item) => item.message).join(', ');
  } else if (err.code === 11000) {
    status = 409;
    message = 'A record with this unique value already exists.';
  } else if (err.name === 'CastError') {
    status = 400;
    message = 'Invalid resource identifier or field value.';
  }
  if (status >= 500) console.error(err);
  res.status(status).json({ message, ...(process.env.NODE_ENV === 'development' && status >= 500 ? { stack: err.stack } : {}) });
}

module.exports = { notFound, errorHandler };
