export function invalidRequest(message = 'Invalid request.') {
  return Object.assign(new Error(message), { code: 'INVALID_REQUEST', status: 400 });
}

export function resourceNotFound() {
  return Object.assign(new Error('The requested resource was not found.'), { code: 'NOT_FOUND', status: 404 });
}