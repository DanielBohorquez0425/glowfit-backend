import * as userRepository from "../repositories/userRepository.js";
import * as gymMembershipRepository from "../repositories/gymMembershipRepository.js";
import * as dailyfitService from "./dailyfitService.js";
import * as streakService from "./streakService.js";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import * as appleAuthService from "./appleAuthService.js";
import { generateAccessToken } from "../utils/jwtUtils.js";
import { sendPasswordResetCode, sendPasswordSetupEmail } from "./emailService.js";

const calculateBMI = (weight, height) => {
  if (!weight || !height || weight <= 0 || height <= 0) {
    return null;
  }
  // Convertir altura de cm a metros
  const heightInMeters = height / 100;
  // IMC = peso (kg) / altura² (m²)
  const bmi = weight / (heightInMeters * heightInMeters);
  // Redondear a 2 decimales
  return Math.round(bmi * 100) / 100;
};

export const register = async (userData) => {
  const {
    email,
    password,
    name,
    last_name,
    date_of_birth,
    weight,
    height,
    gender,
    bmi,
  } = userData;

  // Incluye eliminados: el email de una cuenta eliminada queda ocupado.
  const existingUser = await userRepository.findByEmailIncludingDeleted(email);
  if (existingUser) {
    throw new Error("El usuario ya existe.");
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const newUser = await userRepository.create({
    email,
    password: hashedPassword,
    name: name || null,
    last_name: last_name || null,
    date_of_birth: date_of_birth || null,
    weight: weight || null,
    height: height || null,
    gender: gender || null,
    bmi: bmi || null,
  });

  const accessToken = generateAccessToken(newUser.id, newUser.email, newUser.token_version);

  const { password: _, ...userWithoutPassword } = newUser;

  return { user: userWithoutPassword, accessToken };
};

// Valid bcrypt hash (cost 10, same as register) compared when no real hash exists,
// so response time does not reveal whether the account exists or has a password.
const DUMMY_HASH = "$2b$10$DQu3eL8UdlyH4AshColYn.AkUsjk/WVq9haWv2ZtsHbpU1kuRYLE2";

export const login = async (email, password) => {
  const user = await userRepository.findByEmailWithMembership(email);

  // Unknown users and Google-only accounts (no password) get the same error as a wrong password.
  const isValidPassword = await bcrypt.compare(password, user?.password || DUMMY_HASH);
  if (!user || !user.password || !isValidPassword) {
    throw new Error("Credenciales inválidas");
  }

  return await issueSession(user);
};

const issueSession = async (user) => {
  const newTokenVersion = await userRepository.incrementTokenVersion(user.id);
  const accessToken = generateAccessToken(user.id, user.email, newTokenVersion);

  const { gym_membership, password: _, ...userWithoutPassword } = user;

  const mappedMembership = mapGymMembership(gym_membership);

  return { user: { ...userWithoutPassword, gym_membership: mappedMembership }, accessToken };
};

const googleClient = new OAuth2Client();

// Soft-deleted accounts keep their google_id and cannot log in.
const findActiveByGoogleId = async (googleId) => {
  const match = await userRepository.findByGoogleIdIncludingDeleted(googleId);
  if (!match) return null;
  if (match.deleted_at) {
    throw new Error("Credenciales inválidas");
  }
  return await userRepository.findByGoogleIdWithMembership(googleId);
};

const linkOrCreateGoogleUser = async ({ sub, email, given_name, family_name }) => {
  // Case-insensitive: registration stores emails exactly as typed, so
  // case-variants can coexist and make the match ambiguous.
  const matches = await userRepository.findManyByEmailInsensitiveIncludingDeleted(email);
  if (matches.length > 1) {
    throw new Error("GOOGLE_ACCOUNT_CONFLICT");
  }
  const existing = matches[0];
  if (existing) {
    // Deleted accounts keep their email occupied and cannot log in.
    if (existing.deleted_at) {
      throw new Error("Credenciales inválidas");
    }
    // Safe to link: Google verified ownership of this email.
    // Clear the password: registration does not verify emails, so a third
    // party could have pre-registered this address with a password they know.
    await userRepository.linkGoogleId(existing.id, { google_id: sub, password: null });
  } else {
    await userRepository.create({
      email,
      google_id: sub,
      name: given_name || null,
      last_name: family_name || null,
      password: null,
    });
  }
};

export const googleLogin = async (idToken) => {
  const audience = (process.env.GOOGLE_CLIENT_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  if (audience.length === 0) {
    throw new Error("GOOGLE_CLIENT_IDS_NOT_CONFIGURED");
  }

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({ idToken, audience });
    payload = ticket.getPayload();
  } catch {
    throw new Error("INVALID_GOOGLE_TOKEN");
  }
  if (!payload) {
    throw new Error("INVALID_GOOGLE_TOKEN");
  }
  if (payload.email_verified !== true) {
    throw new Error("GOOGLE_EMAIL_NOT_VERIFIED");
  }

  if (typeof payload.email !== "string" || typeof payload.sub !== "string") {
    throw new Error("INVALID_GOOGLE_TOKEN");
  }

  const { sub, given_name, family_name } = payload;
  const email = payload.email.toLowerCase();

  let user = await findActiveByGoogleId(sub);
  if (!user) {
    try {
      await linkOrCreateGoogleUser({ sub, email, given_name, family_name });
    } catch (error) {
      // Concurrent first login: another request already created/linked this google_id.
      if (error.code !== "P2002") throw error;
    }
    user = await findActiveByGoogleId(sub);
  }
  if (!user) {
    throw new Error("Credenciales inválidas");
  }

  return await issueSession(user);
};

// Soft-deleted accounts keep their apple_id and cannot log in.
const findActiveByAppleId = async (appleId) => {
  const match = await userRepository.findByAppleIdIncludingDeleted(appleId);
  if (!match) return null;
  if (match.deleted_at) {
    throw new Error("Credenciales inválidas");
  }
  return await userRepository.findByAppleIdWithMembership(appleId);
};

const linkOrCreateAppleUser = async ({ sub, email, givenName, familyName }) => {
  if (!email) {
    throw new Error("APPLE_EMAIL_REQUIRED");
  }
  // Case-insensitive: registration stores emails exactly as typed, so
  // case-variants can coexist and make the match ambiguous.
  const matches = await userRepository.findManyByEmailInsensitiveIncludingDeleted(email);
  if (matches.length > 1) {
    throw new Error("APPLE_ACCOUNT_CONFLICT");
  }
  const existing = matches[0];
  if (existing) {
    // Deleted accounts keep their email occupied and cannot log in.
    if (existing.deleted_at) {
      throw new Error("Credenciales inválidas");
    }
    // Safe to link: Apple verified ownership of this email.
    // Clear the password: registration does not verify emails, so a third
    // party could have pre-registered this address with a password they know.
    await userRepository.linkAppleId(existing.id, { apple_id: sub, password: null });
  } else {
    await userRepository.create({
      email,
      apple_id: sub,
      name: givenName,
      last_name: familyName,
      password: null,
    });
  }
};

// The code exchange is best-effort: it only enables revocation on account deletion,
// so a failure must not block the login.
const storeAppleRefreshToken = async (userId, sub, authorizationCode, clientId) => {
  if (!authorizationCode || !appleAuthService.isRevocationConfigured()) return;
  try {
    const { refreshToken, sub: codeSub } = await appleAuthService.exchangeAuthorizationCode(
      authorizationCode,
      clientId,
    );
    if (codeSub !== sub) return;
    await userRepository.setAppleRefreshToken(userId, refreshToken);
  } catch (error) {
    console.error("No se pudo guardar el refresh token de Apple:", error.message);
  }
};

const cleanName = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);

// fullName is only sent by Apple on the first authorization, so it is used
// solely when this login creates the account. The email is read from the
// verified token, never from the request body.
export const appleLogin = async ({ identityToken, authorizationCode, fullName }) => {
  const clientId = process.env.APPLE_CLIENT_ID;
  if (!clientId) {
    throw new Error("APPLE_CLIENT_ID_NOT_CONFIGURED");
  }

  const payload = await appleAuthService.verifyIdentityToken(identityToken, clientId);

  if (typeof payload.sub !== "string") {
    throw new Error("INVALID_APPLE_TOKEN");
  }
  const hasEmail = typeof payload.email === "string" && payload.email !== "";
  // Apple sends email_verified as the string "true" or as a boolean.
  if (hasEmail && payload.email_verified !== true && payload.email_verified !== "true") {
    throw new Error("APPLE_EMAIL_NOT_VERIFIED");
  }

  const { sub } = payload;
  const email = hasEmail ? payload.email.toLowerCase() : null;

  let user = await findActiveByAppleId(sub);
  if (!user) {
    try {
      await linkOrCreateAppleUser({
        sub,
        email,
        givenName: cleanName(fullName?.givenName),
        familyName: cleanName(fullName?.familyName),
      });
    } catch (error) {
      // Concurrent first login: another request already created/linked this apple_id.
      if (error.code !== "P2002") throw error;
    }
    user = await findActiveByAppleId(sub);
  }
  if (!user) {
    throw new Error("Credenciales inválidas");
  }

  await storeAppleRefreshToken(user.id, sub, authorizationCode, clientId);

  return await issueSession(user);
};

// Apple requires revoking its token when the user deletes the account.
// Best-effort: the deletion itself must not fail because of Apple.
const revokeAppleAccess = async (userId) => {
  const credentials = await userRepository.findAppleCredentials(userId);
  if (!credentials?.apple_refresh_token) return;

  const clientId = process.env.APPLE_CLIENT_ID;
  if (!clientId || !appleAuthService.isRevocationConfigured()) {
    console.warn(`Apple no está configurado: no se revocó el token del usuario ${userId}`);
    return;
  }
  try {
    await appleAuthService.revokeRefreshToken(credentials.apple_refresh_token, clientId);
    await userRepository.setAppleRefreshToken(userId, null);
  } catch (error) {
    console.error(`No se pudo revocar el token de Apple del usuario ${userId}:`, error.message);
  }
};

export const getUsers = async () => {
  return await userRepository.findAll();
};

const mapGymMembership = (rawMembership) => {
  if (!rawMembership) return null;
  return {
    gym_id: rawMembership.gym_id,
    status: rawMembership.status,
    gym_roles: rawMembership.gym_roles,
    active_role: rawMembership.active_role,
    trainer_id: rawMembership.trainer_id,
    trainer: rawMembership.users_gym_memberships_trainer_idTousers || null,
    plan: rawMembership.plan,
    start_date: rawMembership.start_date,
    end_date: rawMembership.end_date,
    gym: rawMembership.gyms,
  };
};

export const getUserById = async (userId) => {
  const user = await userRepository.findById(userId);
  if (!user) return null;

  const { gym_membership, ...rest } = user;

  const mappedMembership = mapGymMembership(gym_membership);

  return {
    ...rest,
    gym_membership: mappedMembership,
  };
};

export const getProfile = async (userId) => {
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new Error("Usuario no encontrado");
  }

  const { gym_membership, ...rest } = user;

  const mappedMembership = mapGymMembership(gym_membership);

  return {
    ...rest,
    gym_membership: mappedMembership,
  };
};

export const switchActiveRole = async (userId, role) => {
  const membership = await gymMembershipRepository.findMembershipByUserId(userId);

  if (!membership) {
    throw new Error("NO_MEMBERSHIP");
  }

  if (!membership.gym_roles.includes(role)) {
    throw new Error("ROLE_NOT_IN_MEMBERSHIP");
  }

  const updated = await gymMembershipRepository.setActiveRole(membership.id, role);

  return mapGymMembership(updated);
};

/**
 * Autoriza la gestión de la asignación de entrenador de un miembro.
 * Pasa si el actor es ADMIN/SUPERADMIN global, o GYM_ADMIN del mismo gym
 * que el miembro (el caso del dashboard web).
 *
 * @throws {Error} FORBIDDEN
 */
const assertCanManageTrainerAssignment = async (actorId, memberMembership) => {
  const globalRole = await userRepository.findRoleById(actorId);
  if (globalRole === "ADMIN" || globalRole === "SUPERADMIN") return;

  const actorMembership = await gymMembershipRepository.findMembershipByUserId(actorId);

  if (
    actorMembership &&
    actorMembership.gym_id === memberMembership.gym_id &&
    actorMembership.active_role === "GYM_ADMIN"
  ) {
    return;
  }

  throw new Error("FORBIDDEN");
};

export const assignTrainer = async (actorId, memberUserId, trainerId) => {
  if (memberUserId === trainerId) {
    throw new Error("CANNOT_ASSIGN_SELF");
  }

  const memberMembership = await gymMembershipRepository.findMembershipByUserId(memberUserId);

  if (!memberMembership) {
    throw new Error("MEMBER_NO_MEMBERSHIP");
  }

  await assertCanManageTrainerAssignment(actorId, memberMembership);

  const trainerMembership = await gymMembershipRepository.findMembershipByUserId(trainerId);

  if (!trainerMembership) {
    throw new Error("TRAINER_NO_MEMBERSHIP");
  }

  if (!trainerMembership.gym_roles.includes("TRAINER")) {
    throw new Error("NOT_A_TRAINER");
  }

  if (memberMembership.gym_id !== trainerMembership.gym_id) {
    throw new Error("TRAINER_DIFFERENT_GYM");
  }

  const updated = await gymMembershipRepository.assignTrainer(memberMembership.id, trainerId);

  return mapGymMembership(updated);
};

export const unassignTrainer = async (actorId, memberUserId) => {
  const memberMembership = await gymMembershipRepository.findMembershipByUserId(memberUserId);

  if (!memberMembership) {
    throw new Error("MEMBER_NO_MEMBERSHIP");
  }

  await assertCanManageTrainerAssignment(actorId, memberMembership);

  const updated = await gymMembershipRepository.assignTrainer(memberMembership.id, null);

  return mapGymMembership(updated);
};

/**
 * Elimina (soft delete) un usuario. Autoriza en este orden:
 * 1. El actor se elimina a sí mismo.
 * 2. El actor tiene rol global ADMIN/SUPERADMIN.
 * 3. El actor es GYM_ADMIN del mismo gym que el usuario objetivo.
 *
 * @throws {Error} USER_NOT_FOUND | FORBIDDEN
 */
export const deleteUser = async (actorId, targetUserId) => {
  const targetUser = await userRepository.findById(targetUserId);
  if (!targetUser) {
    throw new Error("USER_NOT_FOUND");
  }

  if (actorId !== targetUserId) {
    const globalRole = await userRepository.findRoleById(actorId);

    if (globalRole !== "ADMIN" && globalRole !== "SUPERADMIN") {
      const targetMembership = await gymMembershipRepository.findMembershipByUserId(targetUserId);
      const actorMembership = await gymMembershipRepository.findMembershipByUserId(actorId);

      const isGymAdminOfSameGym =
        targetMembership &&
        actorMembership &&
        actorMembership.gym_id === targetMembership.gym_id &&
        actorMembership.active_role === "GYM_ADMIN";

      if (!isGymAdminOfSameGym) {
        throw new Error("FORBIDDEN");
      }
    }
  }

  const deleted = await userRepository.softDelete(targetUserId);
  await revokeAppleAccess(targetUserId);
  return deleted;
};

export const updateUser = async (userId, data, { clientDate } = {}) => {
  if (data.goals !== undefined) {
    const goalExists = await userRepository.goalExists(data.goals.connect.id);
    if (!goalExists) throw new Error("GOAL_NOT_FOUND");
  }

  // Si se actualizan weight o height, calcular el IMC automáticamente
  if (data.weight !== undefined || data.height !== undefined) {
    // Obtener los valores actuales del usuario si no están en data
    const currentUser = await userRepository.findById(userId);

    const weight = data.weight !== undefined ? data.weight : currentUser.weight;
    const height = data.height !== undefined ? data.height : currentUser.height;

    // Calcular el IMC
    const bmi = calculateBMI(weight, height);

    // Agregar el IMC a los datos a actualizar
    data.bmi = bmi;
  }

  const updatedUser = await userRepository.update(userId, data);

  // Recalculate DailyFit nutrition targets (creating them if missing) when a
  // field they depend on changed. goal_id arrives here as `goals: { connect }`.
  const touchesNutritionInputs =
    data.weight !== undefined ||
    data.height !== undefined ||
    data.date_of_birth !== undefined ||
    data.gender !== undefined ||
    data.goals !== undefined ||
    data.user_training_days !== undefined;

  if (!touchesNutritionInputs) {
    const current = await dailyfitService.getStoredTargets(userId);
    return {
      ...updatedUser,
      nutrition_targets: current,
      nutrition_targets_status: "UNCHANGED",
    };
  }

  const recalculated = await dailyfitService.recalculateTargetsForProfileEdit(userId, clientDate);
  return {
    ...updatedUser,
    nutrition_targets: recalculated,
    nutrition_targets_status: recalculated ? "RECALCULATED" : "INCOMPLETE_PROFILE",
  };
};

export const getUserActivity = async (userId, options) => {
  if (!userId) {
    throw new Error("El ID del usuario es obligatorio");
  }

  // Validar que el usuario existe
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new Error("Usuario no encontrado");
  }

  return await userRepository.getUserActivity(userId, options);
};

export const setActiveRoutineForDay = async (userId, day, routineId) => {
  if (!userId) {
    throw new Error("El ID del usuario es obligatorio");
  }
  if (!routineId) {
    throw new Error("El ID de la rutina es obligatorio");
  }
  if (day === undefined || day === null) {
    throw new Error("El día es obligatorio");
  }

  const dayNum = parseInt(day, 10);
  if (isNaN(dayNum) || dayNum < 1 || dayNum > 7) {
    throw new Error("El día debe ser un número entre 1 y 7");
  }

  return await userRepository.setActiveRoutineForDay(userId, dayNum, routineId);
};

export const getStreak = async (userId) => {
  if (!userId) {
    throw new Error("El ID del usuario es obligatorio");
  }

  const user = await userRepository.findById(userId);
  if (!user) {
    throw new Error("Usuario no encontrado");
  }

  return await streakService.getStreak(userId);
};

export const getWeeklyActivity = async (userId, week, year) => {
  if (!userId) {
    throw new Error("El ID del usuario es obligatorio");
  }

  // Validar que el usuario existe
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new Error("Usuario no encontrado");
  }

  // Si no se proporciona semana o año, usar la semana actual
  const currentDate = new Date();
  const currentYear = year || currentDate.getFullYear();
  const currentWeek = week || getISOWeekNumber(currentDate);

  return await userRepository.getWeeklyActivity(userId, currentWeek, currentYear);
};

// ── Password Reset ────────────────────────────────────────────────────────────

export const forgotPassword = async (email) => {
  const user = await userRepository.findByEmail(email);
  // Responder siempre 200 para no revelar si el email existe
  if (!user) return;

  const code = Math.floor(100000 + Math.random() * 900000).toString();
  const hashedCode = await bcrypt.hash(code, 10);

  await userRepository.createPasswordResetCode(user.id, hashedCode);
  await sendPasswordResetCode(email, code);
};

export const verifyResetCode = async (email, code) => {
  const user = await userRepository.findByEmail(email);
  if (!user) throw new Error("INVALID_CODE");

  const record = await userRepository.findActiveResetCode(user.id);
  if (!record) throw new Error("INVALID_CODE");

  const isValid = await bcrypt.compare(code, record.code);
  if (!isValid) throw new Error("INVALID_CODE");

  await userRepository.markResetCodeAsUsed(record.id);

  const resetToken = jwt.sign(
    { userId: user.id, purpose: "password_reset" },
    process.env.JWT_SECRET,
    { expiresIn: "15m" }
  );

  return { reset_token: resetToken };
};

export const resetPassword = async (resetToken, newPassword) => {
  let payload;
  try {
    payload = jwt.verify(resetToken, process.env.JWT_SECRET);
  } catch {
    throw new Error("INVALID_TOKEN");
  }

  if (payload.purpose !== "password_reset") throw new Error("INVALID_TOKEN");

  const hashedPassword = await bcrypt.hash(newPassword, 10);
  await userRepository.updatePassword(payload.userId, hashedPassword);
};

// ─────────────────────────────────────────────────────────────────────────────

// ── Gym Admin Creation (solo GYM_ADMIN puede crear) ──────────────────────────

export const createGymAdmin = async (creatorId, userData) => {
  const { email, password, name, last_name, role, plan, notes } = userData;

  // Validar campos obligatorios (password ya no es obligatorio)
  if (!email) {
    throw new Error("EMAIL_REQUIRED");
  }

  // Si no se proporciona password, generar uno random
  const finalPassword = password || crypto.randomUUID();
  const hashedPassword = await bcrypt.hash(finalPassword, 10);

  // Crear usuario + membresía (valida creador y gym dentro de la transacción)
  const result = await userRepository.createGymAdmin(creatorId, {
    email,
    password: hashedPassword,
    name: name || null,
    last_name: last_name || null,
    role: role || "USER",
    plan: plan || null,
    notes: notes || null,
  });

  // Si no se proporcionó password, generar token de setup y enviar email
  if (!password) {
    await sendPasswordSetupToken(email, result.user.id);
  }

  // Retornar sin password
  const { password: _, ...userWithoutPassword } = result.user;

  return {
    user: userWithoutPassword,
    gym: result.gym,
    membership: result.membership,
    password_setup_sent: !password,
  };
};

// ── Password Setup (invitación para establecer contraseña) ──────────────────

const sendPasswordSetupToken = async (email, userId) => {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const hashedToken = crypto.createHash("sha256").update(rawToken).digest("hex");

  await userRepository.createPasswordSetupToken(userId, hashedToken);
  await sendPasswordSetupEmail(email, rawToken);
};

export const setupPassword = async (token, newPassword) => {
  if (!token || !newPassword) {
    throw new Error("TOKEN_AND_PASSWORD_REQUIRED");
  }

  // Hashear el token recibido para buscarlo en DB
  const hashedToken = crypto.createHash("sha256").update(token).digest("hex");

  const record = await userRepository.findValidPasswordSetupToken(hashedToken);
  if (!record) {
    throw new Error("INVALID_TOKEN");
  }

  // Actualizar la contraseña del usuario
  const hashedPassword = await bcrypt.hash(newPassword, 10);
  await userRepository.updatePassword(record.user_id, hashedPassword);

  // Marcar token como usado
  await userRepository.markPasswordSetupTokenAsUsed(record.id);

  // Invalidar tokens de acceso anteriores (por si el usuario ya existía con otra password)
  await userRepository.incrementTokenVersion(record.user_id);
};

// ─────────────────────────────────────────────────────────────────────────────

const getISOWeekNumber = (date) => {
  const tempDate = new Date(date.getTime());
  tempDate.setHours(0, 0, 0, 0);
  // Jueves de la semana actual
  tempDate.setDate(tempDate.getDate() + 3 - ((tempDate.getDay() + 6) % 7));
  // Primer jueves del año
  const week1 = new Date(tempDate.getFullYear(), 0, 4);
  // Calcular el número de semana
  return 1 + Math.round(((tempDate - week1) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7);
};
