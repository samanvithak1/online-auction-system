function errorHandler(err, req, res, next) {
  console.error('Unhandled Error:', err.stack || err.message || err);

  const statusCode = err.statusCode || err.status || 500;
  const message = statusCode === 500 ? 'An internal server error occurred' : err.message;

  res.status(statusCode).json({
    error: message,
  });
}

module.exports = errorHandler;
