// src/middleware/requestContext.js
const crypto = require('crypto');
const pkg = require('../../package.json');

const SERVICE_NAME = pkg.name || 'd1-project-intake';
const SERVICE_VERSION = process.env.APP_VERSION || pkg.version || '0.3.0';

function generateCorrelationId() {
  if (typeof crypto.randomUUID === 'function') {
    return `req-${crypto.randomUUID()}`;
  }
  return `req-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
}

function requestContext(req, res, next) {
  const incoming =
    req.headers['x-correlation-id'] ||
    req.headers['x-request-id'] ||
    '';

  const correlationId =
    typeof incoming === 'string' && incoming.trim().length > 0
      ? incoming.trim().slice(0, 128)
      : generateCorrelationId();

  req.correlationId = correlationId;
  req.serviceMeta = {
    serviceName: SERVICE_NAME,
    serviceVersion: SERVICE_VERSION
  };

  res.setHeader('X-Correlation-Id', correlationId);
  res.setHeader('X-Service-Name', SERVICE_NAME);
  res.setHeader('X-Service-Version', SERVICE_VERSION);
  next();
}

module.exports = {
  requestContext,
  SERVICE_NAME,
  SERVICE_VERSION
};