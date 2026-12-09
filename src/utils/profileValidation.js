/**
 * Pure validation for PUT /users/:id (profile edit). No I/O.
 * Returns `{ data, errors, clientDate }`: `data` is the Prisma-ready update
 * payload, `errors` is a list of `{ field, message }` (empty when valid), and
 * `clientDate` is the optional local "today" (a UTC-midnight Date) that is
 * never persisted on the user.
 */

const LEVELS = ["beginner", "intermediate", "advanced"];

// Read-only fields the app may echo back from a previous GET: ignored, never applied.
const IGNORED_FIELDS = new Set(["id", "email", "password", "created_at", "updated_at", "bmi", "role"]);

const EDITABLE_FIELDS = new Set([
  "name",
  "last_name",
  "date_of_birth",
  "gender",
  "goal_id",
  "height",
  "weight",
  "level",
  "has_disability",
  "disability_description",
  "user_training_days",
  "training_days",
  "client_date",
]);

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const validateText = (field, value, max, errors) => {
  if (typeof value !== "string" || value.trim() === "" || value.trim().length > max) {
    errors.push({ field, message: `${field} debe ser un texto de 1 a ${max} caracteres.` });
    return undefined;
  }
  return value.trim();
};

const validateRange = (field, value, min, max, unit, errors) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    errors.push({ field, message: `${field} debe ser un número entre ${min} y ${max} ${unit}.` });
    return undefined;
  }
  return value;
};

const validateDateOfBirth = (value, errors) => {
  const date = typeof value === "string" ? new Date(value) : null;
  const now = new Date();
  const oldest = new Date(Date.UTC(now.getUTCFullYear() - 120, now.getUTCMonth(), now.getUTCDate()));

  if (!date || Number.isNaN(date.getTime()) || date > now || date < oldest) {
    errors.push({
      field: "date_of_birth",
      message: "date_of_birth debe ser una fecha válida (ISO 8601), no futura y de máximo 120 años atrás.",
    });
    return undefined;
  }
  return date;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** client_date: the user's local calendar day (YYYY-MM-DD), within +-1 day of the UTC date. */
const validateClientDate = (value, errors, now) => {
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00.000Z`)
    : null;
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  if (
    !date ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value ||
    Math.abs(date.getTime() - todayUtc) > DAY_MS
  ) {
    errors.push({
      field: "client_date",
      message: "client_date debe ser una fecha YYYY-MM-DD a lo sumo 1 día de diferencia con la fecha UTC actual.",
    });
    return undefined;
  }
  return date;
};

const parseDayIds = (field, rawIds, errors) => {
  const valid =
    Array.isArray(rawIds) &&
    rawIds.every((day) => Number.isInteger(day) && day >= 1 && day <= 7);

  if (!valid) {
    errors.push({ field, message: `${field} debe contener días enteros entre 1 y 7.` });
    return undefined;
  }
  if (new Set(rawIds).size !== rawIds.length) {
    errors.push({ field, message: "No se pueden asignar días de entrenamiento duplicados." });
    return undefined;
  }
  return rawIds;
};

export const validateProfileUpdate = (body, now = new Date()) => {
  const errors = [];
  const data = {};
  let clientDate;

  const unknown = Object.keys(body).filter(
    (key) => !EDITABLE_FIELDS.has(key) && !IGNORED_FIELDS.has(key),
  );
  for (const key of unknown) {
    errors.push({ field: key, message: `El campo ${key} no existe o no se puede editar.` });
  }

  for (const field of ["name", "last_name"]) {
    if (body[field] !== undefined) {
      const value = validateText(field, body[field], 100, errors);
      if (value !== undefined) data[field] = value;
    }
  }

  if (body.date_of_birth !== undefined) {
    const value = validateDateOfBirth(body.date_of_birth, errors);
    if (value !== undefined) data.date_of_birth = value;
  }

  if (body.gender !== undefined) {
    const value = validateText("gender", body.gender, 30, errors);
    if (value !== undefined) data.gender = value;
  }

  if (body.weight !== undefined) {
    const value = validateRange("weight", body.weight, 20, 500, "kg", errors);
    if (value !== undefined) data.weight = value;
  }

  if (body.height !== undefined) {
    const value = validateRange("height", body.height, 50, 260, "cm", errors);
    if (value !== undefined) data.height = value;
  }

  if (body.level !== undefined) {
    if (LEVELS.includes(body.level)) {
      data.level = body.level;
    } else {
      errors.push({ field: "level", message: `level debe ser uno de: ${LEVELS.join(", ")}.` });
    }
  }

  if (body.has_disability !== undefined) {
    if (typeof body.has_disability === "boolean") {
      data.has_disability = body.has_disability;
    } else {
      errors.push({ field: "has_disability", message: "has_disability debe ser true o false." });
    }
  }

  if (body.disability_description !== undefined) {
    const value = body.disability_description;
    if (value === null || (typeof value === "string" && value.length <= 500)) {
      data.disability_description = value;
    } else {
      errors.push({
        field: "disability_description",
        message: "disability_description debe ser un texto de hasta 500 caracteres o null.",
      });
    }
  }

  if (body.goal_id !== undefined) {
    if (Number.isInteger(body.goal_id) && body.goal_id > 0) {
      data.goals = { connect: { id: body.goal_id } };
    } else {
      errors.push({ field: "goal_id", message: "goal_id debe ser un entero positivo." });
    }
  }

  if (body.user_training_days !== undefined && body.training_days !== undefined) {
    errors.push({
      field: "training_days",
      message: "Envía user_training_days o training_days, no ambos.",
    });
  } else if (body.user_training_days !== undefined) {
    const create = body.user_training_days?.create;
    const rawIds = Array.isArray(create)
      ? create.map((entry) => (isPlainObject(entry) ? entry.day_id : undefined))
      : undefined;
    const dayIds = parseDayIds("user_training_days", rawIds, errors);
    if (dayIds) data.user_training_days = { create: dayIds.map((day_id) => ({ day_id })) };
  } else if (body.training_days !== undefined) {
    const dayIds = parseDayIds("training_days", body.training_days, errors);
    if (dayIds) data.user_training_days = { create: dayIds.map((day_id) => ({ day_id })) };
  }

  if (body.client_date !== undefined) {
    clientDate = validateClientDate(body.client_date, errors, now);
  }

  return { data, errors, clientDate };
};
