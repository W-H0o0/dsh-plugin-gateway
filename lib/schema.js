import crypto from 'node:crypto';

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}

export function canonicalJson(value) { return canonical(value); }
export function computeSchemaVersion(parameters) {
  return crypto.createHash('sha256').update(canonical(parameters ?? {})).digest('hex').slice(0, 12);
}

function normalizeSchema(parameters) {
  if (!parameters || typeof parameters !== 'object') return { type: 'object', properties: {}, required: [], additionalProperties: true };
  if (parameters.type === 'object' || parameters.properties || parameters.required || parameters.additionalProperties !== undefined) {
    return { type: 'object', properties: parameters.properties || {}, required: Array.isArray(parameters.required) ? parameters.required : [], additionalProperties: parameters.additionalProperties !== undefined ? parameters.additionalProperties : true, ...parameters };
  }
  const properties = {};
  const required = [];
  for (const [name, spec] of Object.entries(parameters)) {
    if (spec && typeof spec === 'object') {
      const { required: req, description, enum: enumValue, ...rest } = spec;
      properties[name] = { ...rest, ...(description !== undefined ? { description } : {}), ...(enumValue !== undefined ? { enum: enumValue } : {}) };
      if (req) required.push(name);
    } else properties[name] = { type: typeof spec };
  }
  return { type: 'object', properties, required, additionalProperties: false };
}

function typeOk(value, type) {
  if (type === undefined) return true;
  if (type === 'null') return value === null;
  if (type === 'array') return Array.isArray(value);
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'integer') return Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  return typeof value === type;
}

function validateValue(value, schema, path, errors) {
  if (!typeOk(value, schema?.type)) { errors.push({ path, message: 'must be ' + schema.type }); return; }
  if (schema?.enum && !schema.enum.some(v => canonical(v) === canonical(value))) errors.push({ path, message: 'must be one of enum values', enum: schema.enum });
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push({ path, message: 'minLength' });
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push({ path, message: 'maxLength' });
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push({ path, message: 'minimum' });
    if (schema.maximum !== undefined && value > schema.maximum) errors.push({ path, message: 'maximum' });
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) errors.push({ path, message: 'exclusiveMinimum' });
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) errors.push({ path, message: 'exclusiveMaximum' });
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push({ path, message: 'minItems' });
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push({ path, message: 'maxItems' });
    if (schema.items) value.forEach((v, i) => validateValue(v, schema.items, path + '[' + i + ']', errors));
  }
  if (schema?.type === 'object' && value && typeof value === 'object' && !Array.isArray(value)) {
    const props = schema.properties || {};
    for (const [key, child] of Object.entries(props)) if (key in value) validateValue(value[key], child, path ? path + '.' + key : key, errors);
    if (schema.additionalProperties === false) for (const key of Object.keys(value)) if (!(key in props)) errors.push({ path: path ? path + '.' + key : key, message: 'additionalProperties' });
    else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') for (const [key, val] of Object.entries(value)) if (!(key in props)) validateValue(val, schema.additionalProperties, path ? path + '.' + key : key, errors);
  }
}

export function validateArguments(parameters, args) {
  const schema = normalizeSchema(parameters);
  const errors = [];
  if (args === undefined || args === null) args = {};
  if (!typeOk(args, schema.type)) errors.push({ path: '$', message: 'must be object' });
  if (args && typeof args === 'object' && !Array.isArray(args)) {
    for (const key of schema.required || []) if (!(key in args)) errors.push({ path: key, message: 'required' });
    validateValue(args, schema, '$', errors);
  }
  return { ok: errors.length === 0, errors };
}

export { normalizeSchema };
