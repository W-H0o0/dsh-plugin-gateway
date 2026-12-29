import { createHash } from 'node:crypto';

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}

export function canonicalJson(value) {
  return canonical(value);
}

export function computeSchemaVersion(parameters) {
  return createHash('sha256').update(canonical(parameters ?? {})).digest('hex').slice(0, 12);
}

function typeOk(value, type) {
  if (type === undefined) return true;
  const types = Array.isArray(type) ? type : [type];
  return types.some((item) => {
    if (item === 'null') return value === null;
    if (item === 'array') return Array.isArray(value);
    if (item === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
    if (item === 'integer') return Number.isInteger(value);
    if (item === 'number') return typeof value === 'number' && Number.isFinite(value);
    return typeof value === item;
  });
}

function schemaObject(schema) {
  return schema && typeof schema === 'object' && !Array.isArray(schema) ? schema : {};
}

function matchesSchema(value, schema) {
  const errors = [];
  validateValue(value, schemaObject(schema), '$', errors);
  return errors.length === 0;
}

function validateValue(value, schema, path, errors) {
  const current = schemaObject(schema);
  if (Array.isArray(current.allOf)) {
    for (const branch of current.allOf) validateValue(value, branch, path, errors);
  }
  if (Array.isArray(current.anyOf) && !current.anyOf.some((branch) => matchesSchema(value, branch))) {
    errors.push({ path, message: 'anyOf' });
  }
  if (Array.isArray(current.oneOf)) {
    const matches = current.oneOf.filter((branch) => matchesSchema(value, branch)).length;
    if (matches !== 1) errors.push({ path, message: `oneOf:${matches}` });
  }
  if (!typeOk(value, current.type)) {
    errors.push({ path, message: `must be ${Array.isArray(current.type) ? current.type.join('|') : String(current.type)}` });
    return;
  }
  if (Object.prototype.hasOwnProperty.call(current, 'const') && canonical(current.const) !== canonical(value)) {
    errors.push({ path, message: 'const' });
  }
  if (Array.isArray(current.enum) && !current.enum.some((item) => canonical(item) === canonical(value))) {
    errors.push({ path, message: 'enum' });
  }
  if (typeof value === 'string') {
    if (typeof current.minLength === 'number' && value.length < current.minLength) errors.push({ path, message: 'minLength' });
    if (typeof current.maxLength === 'number' && value.length > current.maxLength) errors.push({ path, message: 'maxLength' });
    if (typeof current.pattern === 'string') {
      let expression;
      try { expression = new RegExp(current.pattern); } catch { expression = null; }
      if (expression && !expression.test(value)) errors.push({ path, message: 'pattern' });
    }
  }
  if (typeof value === 'number') {
    if (typeof current.minimum === 'number' && value < current.minimum) errors.push({ path, message: 'minimum' });
    if (typeof current.maximum === 'number' && value > current.maximum) errors.push({ path, message: 'maximum' });
    if (typeof current.exclusiveMinimum === 'number' && value <= current.exclusiveMinimum) errors.push({ path, message: 'exclusiveMinimum' });
    if (typeof current.exclusiveMaximum === 'number' && value >= current.exclusiveMaximum) errors.push({ path, message: 'exclusiveMaximum' });
  }
  if (Array.isArray(value)) {
    if (typeof current.minItems === 'number' && value.length < current.minItems) errors.push({ path, message: 'minItems' });
    if (typeof current.maxItems === 'number' && value.length > current.maxItems) errors.push({ path, message: 'maxItems' });
    if (current.items && typeof current.items === 'object' && !Array.isArray(current.items)) {
      value.forEach((item, index) => validateValue(item, current.items, `${path}[${index}]`, errors));
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value) && (current.type === 'object' || current.properties || current.required)) {
    const props = current.properties && typeof current.properties === 'object' && !Array.isArray(current.properties) ? current.properties : {};
    const required = Array.isArray(current.required) ? current.required : [];
    for (const key of required) {
      if (!(key in value)) errors.push({ path: path === '$' ? String(key) : `${path}.${key}`, message: 'required' });
    }
    for (const [key, child] of Object.entries(props)) {
      if (key in value) validateValue(value[key], child, path === '$' ? key : `${path}.${key}`, errors);
    }
    if (current.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in props)) errors.push({ path: path === '$' ? key : `${path}.${key}`, message: 'additionalProperties' });
      }
    } else if (current.additionalProperties && typeof current.additionalProperties === 'object' && !Array.isArray(current.additionalProperties)) {
      for (const [key, item] of Object.entries(value)) {
        if (!(key in props)) validateValue(item, current.additionalProperties, path === '$' ? key : `${path}.${key}`, errors);
      }
    }
  }
}

function normalizeSchema(parameters) {
  if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) {
    return { type: 'object', properties: {}, required: [], additionalProperties: true };
  }
  if (parameters.type || parameters.properties || parameters.required || parameters.anyOf || parameters.oneOf || parameters.allOf || parameters.const !== undefined) {
    return parameters;
  }
  const properties = {};
  const required = [];
  for (const [name, raw] of Object.entries(parameters)) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const { required: isRequired, ...rest } = raw;
      properties[name] = rest;
      if (isRequired) required.push(name);
    } else {
      properties[name] = { type: typeof raw };
    }
  }
  return { type: 'object', properties, required, additionalProperties: false };
}

export function validateArguments(parameters, args) {
  const schema = normalizeSchema(parameters);
  const errors = [];
  const value = args === undefined || args === null ? {} : args;
  validateValue(value, schema, '$', errors);
  return { ok: errors.length === 0, errors };
}

