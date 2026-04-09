class HttpError extends Error {
  constructor(statusCode, publicMessage, details) {
    super(publicMessage);
    this.statusCode = statusCode;
    this.publicMessage = publicMessage;
    this.details = details;
  }
}

class BadRequestError extends HttpError {
  constructor(message = "Bad Request", details) {
    super(400, message, details);
  }
}

class ConflictError extends HttpError {
  constructor(message = "Conflict", details) {
    super(409, message, details);
  }
}

class NotFoundError extends HttpError {
  constructor(message = "Not Found", details) {
    super(404, message, details);
  }
}

module.exports = { HttpError, BadRequestError, ConflictError, NotFoundError };

