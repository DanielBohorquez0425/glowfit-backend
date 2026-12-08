import * as userService from "../services/userService.js";
import * as accessService from "../services/accessService.js";

// Registro de usuario
export const register = async (req, res) => {
  const { email, password, name, last_name } = req.body;

  if (!email || !password) {
    return res
      .status(400)
      .json({ error: "El email y la contraseña son obligatorios." });
  }

  try {
    const result = await userService.register({
      email,
      password,
      name,
      last_name,
    });
    return res.status(201).json(result);
  } catch (error) {
    if (error.message === "El usuario ya existe.") {
      return res.status(409).json({ error: error.message });
    }
    console.error("Error al crear usuario:", error);
    return res.status(500).json({ error: "Error interno al crear usuario." });
  }
};

// Login de usuario
export const login = async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res
      .status(400)
      .json({ error: "Email y contraseña son obligatorios" });
  }

  try {
    const result = await userService.login(email, password);
    return res.json(result);
  } catch (error) {
    if (error.message === "Credenciales inválidas") {
      return res.status(401).json({ error: error.message });
    }
    console.error("Error en login:", error);
    return res.status(500).json({ error: "Error interno del servidor" });
  }
};

// Login con Google (ID token del SDK nativo)
export const googleLogin = async (req, res) => {
  const { idToken } = req.body;

  if (!idToken || typeof idToken !== "string") {
    return res.status(400).json({ error: "El idToken es obligatorio" });
  }

  try {
    const result = await userService.googleLogin(idToken);
    return res.json(result);
  } catch (error) {
    if (
      error.message === "INVALID_GOOGLE_TOKEN" ||
      error.message === "GOOGLE_EMAIL_NOT_VERIFIED" ||
      error.message === "Credenciales inválidas"
    ) {
      return res.status(401).json({ error: error.message });
    }
    if (error.message === "GOOGLE_ACCOUNT_CONFLICT") {
      return res.status(409).json({ error: "Existen varias cuentas con este email. Contacte a soporte." });
    }
    if (error.message === "GOOGLE_CLIENT_IDS_NOT_CONFIGURED") {
      console.error("Error en login con Google: GOOGLE_CLIENT_IDS no está configurado");
    } else {
      console.error("Error en login con Google:", error);
    }
    return res.status(500).json({ error: "Error interno del servidor" });
  }
};

// Login con Apple (identityToken del SDK nativo de Sign in with Apple)
export const appleLogin = async (req, res) => {
  const { identityToken, authorizationCode, fullName } = req.body;

  if (!identityToken || typeof identityToken !== "string") {
    return res.status(400).json({ error: "El identityToken es obligatorio" });
  }
  if (authorizationCode !== undefined && typeof authorizationCode !== "string") {
    return res.status(400).json({ error: "El authorizationCode debe ser un texto" });
  }
  if (
    fullName !== undefined &&
    (fullName === null || typeof fullName !== "object" || Array.isArray(fullName))
  ) {
    return res.status(400).json({ error: "El fullName debe ser un objeto" });
  }

  try {
    const result = await userService.appleLogin({ identityToken, authorizationCode, fullName });
    return res.json(result);
  } catch (error) {
    if (
      error.message === "INVALID_APPLE_TOKEN" ||
      error.message === "APPLE_EMAIL_NOT_VERIFIED" ||
      error.message === "Credenciales inválidas"
    ) {
      return res.status(401).json({ error: error.message });
    }
    if (error.message === "APPLE_EMAIL_REQUIRED") {
      return res.status(400).json({ error: "El token de Apple no incluye un email" });
    }
    if (error.message === "APPLE_ACCOUNT_CONFLICT") {
      return res.status(409).json({ error: "Existen varias cuentas con este email. Contacte a soporte." });
    }
    if (error.message === "APPLE_KEYS_UNAVAILABLE") {
      console.error("Error en login con Apple: no se pudieron obtener las claves públicas de Apple");
      return res.status(503).json({ error: "Servicio de Apple no disponible, intenta nuevamente" });
    }
    if (error.message === "APPLE_CLIENT_ID_NOT_CONFIGURED") {
      console.error("Error en login con Apple: APPLE_CLIENT_ID no está configurado");
    } else {
      console.error("Error en login con Apple:", error);
    }
    return res.status(500).json({ error: "Error interno del servidor" });
  }
};

// Logout de usuario
export const logout = async (req, res) => {
  try {
    // En un sistema basado en JWT sin refresh tokens,
    // el logout se maneja en el cliente eliminando el accessToken
    return res.json({
      message: "Sesión cerrada exitosamente. El token debe ser eliminado del cliente."
    });
  } catch (error) {
    console.error("Error en logout:", error);
    return res.status(500).json({ error: "Error interno del servidor" });
  }
};


// Obtener usuarios (protegido)
export const getUsers = async (req, res) => {
  try {
    const users = await userService.getUsers();
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: "Error al obtener usuarios" });
  }
};

// Obtener perfil del usuario autenticado
export const getProfile = async (req, res) => {
  try {
    const user = await userService.getProfile(req.user.userId);
    res.json(user);
  } catch (error) {
    if (error.message === "Usuario no encontrado") {
      return res.status(404).json({ error: error.message });
    }
    res.status(500).json({ error: "Error al obtener perfil" });
  }
};

// Obtener usuario por ID
export const getUserById = async (req, res) => {
  try {
    await accessService.assertCanAccessUserData(req.user.userId, req.params.id);

    const user = await userService.getUserById(req.params.id);
    if (!user) {
      return res.status(404).json({ error: "Usuario no encontrado" });
    }
    res.json(user);
  } catch (error) {
    if (error.message === "FORBIDDEN") {
      return res.status(403).json({ error: "No tienes permisos para ver este usuario" });
    }
    console.error("Error al obtener usuario:", error);
    res.status(500).json({ error: "Error al obtener usuario" });
  }
};

// Actualizar usuario
export const updateUser = async (req, res) => {
  const { id } = req.params;
  let data = req.body;

  // Validación: verificar que req.body exista
  if (!data || typeof data !== "object") {
    return res.status(400).json({ error: "Datos inválidos." });
  }

  // Prevenir actualización de campos sensibles o inmutables
  const {
    id: _,
    email,
    password,
    created_at,
    updated_at,
    goal_id, // Extraer goal_id para manejarlo por separado
    ...allowedData
  } = data;

  // Si viene goal_id, convertirlo a la relación correcta
  if (goal_id !== undefined) {
    allowedData.goals = {
      connect: { id: goal_id },
    };
  }

  // Validación: comprobar si hay datos para actualizar DESPUÉS de filtrar
  if (Object.keys(allowedData).length === 0) {
    return res
      .status(400)
      .json({ error: "No se proporcionaron datos válidos para actualizar." });
  }

  // Si viene date_of_birth, asegurarse de que es un objeto Date
  if (allowedData.date_of_birth) {
    allowedData.date_of_birth = new Date(allowedData.date_of_birth);
  }

  // Validar que no haya day_id duplicados en user_training_days
  if (allowedData.user_training_days?.create) {
    const dayIds = allowedData.user_training_days.create.map(d => d.day_id);
    const uniqueDayIds = new Set(dayIds);

    if (dayIds.length !== uniqueDayIds.size) {
      return res.status(400).json({
        error: "No se pueden asignar días de entrenamiento duplicados."
      });
    }
  }

  try {
    const updatedUser = await userService.updateUser(id, allowedData);
    res.json(updatedUser);
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ error: "Usuario no encontrado." });
    }
    console.error("Error al actualizar usuario:", error);
    res.status(500).json({ error: "Error interno al actualizar usuario." });
  }
};

export const createUser = register;

// Crear gym admin (solo GYM_ADMIN puede crear staff administrativo)
export const createGymAdmin = async (req, res) => {
  const { email, password, name, last_name, role, plan, notes } = req.body;

  // Validar campos obligatorios (password es opcional)
  if (!email) {
    return res.status(400).json({
      error: "El email es obligatorio.",
    });
  }

  // Validar contraseña mínima solo si se proporciona
  if (password && password.length < 6) {
    return res.status(400).json({
      error: "La contraseña debe tener al menos 6 caracteres.",
    });
  }

  try {
    const result = await userService.createGymAdmin(
      req.user.userId, // el admin autenticado
      { email, password, name, last_name, role, plan, notes }
    );

    const message = result.password_setup_sent
      ? "Administrador del gym creado exitosamente. Se envió un email para establecer la contraseña."
      : "Administrador del gym creado exitosamente";

    return res.status(201).json({
      message,
      data: result,
    });
  } catch (error) {
    if (error.message === "USER_ALREADY_EXISTS") {
      return res.status(409).json({ error: "Ya existe un usuario con ese email." });
    }
    if (error.message === "CREATOR_NO_MEMBERSHIP") {
      return res.status(403).json({ error: "No tienes membresía en ningún gimnasio." });
    }
    if (error.message === "NOT_GYM_ADMIN") {
      return res.status(403).json({ error: "Solo los administradores del gym pueden crear administradores." });
    }
    console.error("Error al crear gym admin:", error);
    return res.status(500).json({ error: "Error interno al crear administrador del gym." });
  }
};

// Solicitar código de reset de contraseña
export const forgotPassword = async (req, res) => {
  const { email } = req.body;
  if (!email) {
    return res.status(400).json({ error: "El email es obligatorio." });
  }
  try {
    await userService.forgotPassword(email);
    return res.json({ message: "Si el email existe, recibirás un código de verificación." });
  } catch (error) {
    console.error("Error en forgotPassword:", error);
    return res.status(500).json({ error: "Error interno del servidor." });
  }
};

// Verificar el código de 6 dígitos
export const verifyResetCode = async (req, res) => {
  const { email, code } = req.body;
  if (!email || !code) {
    return res.status(400).json({ error: "Email y código son obligatorios." });
  }
  try {
    const result = await userService.verifyResetCode(email, code);
    return res.json(result);
  } catch (error) {
    if (error.message === "INVALID_CODE") {
      return res.status(400).json({ error: "Código inválido o expirado." });
    }
    console.error("Error en verifyResetCode:", error);
    return res.status(500).json({ error: "Error interno del servidor." });
  }
};

// Cambiar la contraseña usando el reset_token
export const resetPassword = async (req, res) => {
  const { reset_token, new_password, confirm_password } = req.body;
  if (!reset_token || !new_password || !confirm_password) {
    return res.status(400).json({ error: "Todos los campos son obligatorios." });
  }
  if (new_password !== confirm_password) {
    return res.status(400).json({ error: "Las contraseñas no coinciden." });
  }
  if (new_password.length < 6) {
    return res.status(400).json({ error: "La contraseña debe tener al menos 6 caracteres." });
  }
  try {
    await userService.resetPassword(reset_token, new_password);
    return res.json({ message: "Contraseña actualizada exitosamente." });
  } catch (error) {
    if (error.message === "INVALID_TOKEN") {
      return res.status(400).json({ error: "Token inválido o expirado." });
    }
    console.error("Error en resetPassword:", error);
    return res.status(500).json({ error: "Error interno del servidor." });
  }
};

// Establecer contraseña desde invitación (setup token)
export const setupPassword = async (req, res) => {
  const { token, password, confirm_password } = req.body;

  if (!token || !password || !confirm_password) {
    return res.status(400).json({ error: "Todos los campos son obligatorios." });
  }
  if (password !== confirm_password) {
    return res.status(400).json({ error: "Las contraseñas no coinciden." });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "La contraseña debe tener al menos 6 caracteres." });
  }

  try {
    await userService.setupPassword(token, password);
    return res.json({ message: "Contraseña establecida exitosamente. Ya puedes iniciar sesión." });
  } catch (error) {
    if (error.message === "INVALID_TOKEN") {
      return res.status(400).json({ error: "Token inválido o expirado." });
    }
    console.error("Error en setupPassword:", error);
    return res.status(500).json({ error: "Error interno del servidor." });
  }
};

export const switchActiveRole = async (req, res) => {
  try {
    const { role } = req.body;

    if (!role) {
      return res.status(400).json({ error: "El rol es obligatorio" });
    }

    const updatedMembership = await userService.switchActiveRole(req.user.userId, role);

    res.json({
      message: "Rol activo actualizado",
      data: updatedMembership,
    });
  } catch (error) {
    if (error.message === "NO_MEMBERSHIP") {
      return res.status(404).json({ error: "No tienes membresía en ningún gym" });
    }
    if (error.message === "ROLE_NOT_IN_MEMBERSHIP") {
      return res.status(400).json({ error: "No tienes ese rol en tu membresía" });
    }
    console.error("Error al cambiar rol activo:", error);
    res.status(500).json({ error: "Error al cambiar rol activo" });
  }
};

export const assignTrainer = async (req, res) => {
  try {
    const { userId } = req.params;
    const { trainerId } = req.body;

    if (!trainerId) {
      return res.status(400).json({ error: "El trainerId es obligatorio" });
    }

    const updatedMembership = await userService.assignTrainer(
      req.user.userId,
      userId,
      trainerId
    );

    res.json({
      message: "Entrenador asignado correctamente",
      data: updatedMembership,
    });
  } catch (error) {
    if (error.message === "FORBIDDEN") {
      return res.status(403).json({ error: "No tienes permisos para asignar entrenadores" });
    }
    if (error.message === "CANNOT_ASSIGN_SELF") {
      return res.status(400).json({ error: "Un usuario no puede ser su propio entrenador" });
    }
    if (error.message === "MEMBER_NO_MEMBERSHIP") {
      return res.status(404).json({ error: "El usuario no tiene membresía en ningún gym" });
    }
    if (error.message === "TRAINER_NO_MEMBERSHIP") {
      return res.status(404).json({ error: "El entrenador no tiene membresía en ningún gym" });
    }
    if (error.message === "NOT_A_TRAINER") {
      return res.status(400).json({ error: "El usuario indicado no tiene el rol TRAINER" });
    }
    if (error.message === "TRAINER_DIFFERENT_GYM") {
      return res.status(400).json({ error: "El entrenador pertenece a otro gimnasio" });
    }
    if (error.code === "P2025") {
      return res.status(404).json({ error: "Registro no encontrado" });
    }
    console.error("Error al asignar entrenador:", error);
    res.status(500).json({ error: "Error al asignar entrenador" });
  }
};

export const unassignTrainer = async (req, res) => {
  try {
    const { userId } = req.params;

    const updatedMembership = await userService.unassignTrainer(req.user.userId, userId);

    res.json({
      message: "Entrenador desasignado correctamente",
      data: updatedMembership,
    });
  } catch (error) {
    if (error.message === "FORBIDDEN") {
      return res.status(403).json({ error: "No tienes permisos para desasignar entrenadores" });
    }
    if (error.message === "MEMBER_NO_MEMBERSHIP") {
      return res.status(404).json({ error: "El usuario no tiene membresía en ningún gym" });
    }
    if (error.code === "P2025") {
      return res.status(404).json({ error: "Registro no encontrado" });
    }
    console.error("Error al desasignar entrenador:", error);
    res.status(500).json({ error: "Error al desasignar entrenador" });
  }
};

export const deleteUser = async (req, res) => {
  try {
    const { userId } = req.params;

    const result = await userService.deleteUser(req.user.userId, userId);

    res.json({
      message: "Usuario eliminado correctamente",
      data: result,
    });
  } catch (error) {
    if (error.message === "FORBIDDEN") {
      return res.status(403).json({ error: "No tienes permisos para eliminar este usuario" });
    }
    if (error.message === "USER_NOT_FOUND") {
      return res.status(404).json({ error: "Usuario no encontrado" });
    }
    if (error.code === "P2025") {
      return res.status(404).json({ error: "Usuario no encontrado" });
    }
    console.error("Error al eliminar usuario:", error);
    res.status(500).json({ error: "Error al eliminar usuario" });
  }
};

export const getUserActivity = async (req, res) => {
  try {
    const { id } = req.params;
    const { limit, page, startDate, endDate, month } = req.query;

    // Autorización: el usuario solo puede ver su propia actividad
    if (req.user.userId !== id) {
      return res.status(403).json({
        error: "No tienes permiso para ver la actividad de este usuario",
      });
    }

    const parsedLimit = limit ? parseInt(limit) : 10;
    const parsedPage = page ? parseInt(page) : 1;
    const offset = (parsedPage - 1) * parsedLimit;

    const options = {
      limit: parsedLimit,
      offset: offset,
      startDate,
      endDate,
      month: month ? parseInt(month) : undefined,
    };

    const result = await userService.getUserActivity(id, options);
    const totalPages = Math.ceil(result.total / parsedLimit);

    res.json({
      pagination: {
        total: result.total,
        page: parsedPage,
        limit: parsedLimit,
        totalPages: totalPages,
        hasNextPage: parsedPage < totalPages,
        hasPreviousPage: parsedPage > 1,
      },
      data: result.completions.map((completion) => ({
        id: completion.id,
        completed_at: completion.completed_at,
        day_of_week: completion.day_of_week,
        day_of_month: new Date(completion.completed_at).getDate(),
        routine: completion.routine,
      })),
    });
  } catch (error) {
    console.error("Error al obtener actividad del usuario:", error);

    if (error.message === "Usuario no encontrado") {
      return res.status(404).json({ error: error.message });
    }

    res.status(500).json({
      error: error.message || "Error al obtener actividad del usuario",
    });
  }
};

// Activar una rutina específica para un día
export const setActiveRoutine = async (req, res) => {
  try {
    const { userId } = req.params;
    const { day, routineId } = req.body;

    // Autorización: el usuario solo puede modificar sus propias rutinas
    if (req.user.userId !== userId) {
      return res.status(403).json({
        error: "No tienes permiso para modificar las rutinas de este usuario",
      });
    }

    // Validar campos requeridos
    if (day === undefined || day === null) {
      return res.status(400).json({ error: "El campo 'day' es obligatorio" });
    }
    if (!routineId) {
      return res
        .status(400)
        .json({ error: "El campo 'routineId' es obligatorio" });
    }

    const result = await userService.setActiveRoutineForDay(
      userId,
      day,
      routineId
    );

    res.json(result);
  } catch (error) {
    console.error("Error al activar rutina:", error);

    if (error.message === "ROUTINE_NOT_FOUND") {
      return res.status(404).json({
        error: "La rutina no existe o no pertenece al usuario",
      });
    }

    if (error.message === "ROUTINE_NOT_ASSIGNED_TO_DAY") {
      return res.status(400).json({
        error: "La rutina no está asignada al día especificado",
      });
    }

    if (
      error.message === "El día debe ser un número entre 1 y 7" ||
      error.message === "El día es obligatorio" ||
      error.message === "El ID de la rutina es obligatorio" ||
      error.message === "El ID del usuario es obligatorio"
    ) {
      return res.status(400).json({ error: error.message });
    }

    res.status(500).json({
      error: error.message || "Error al activar la rutina",
    });
  }
};

// Obtener la racha actual del usuario
export const getStreak = async (req, res) => {
  try {
    const { id } = req.params;

    // Autorización: el usuario solo puede ver su propia racha
    if (req.user.userId !== id) {
      return res.status(403).json({
        error: "No tienes permiso para ver la racha de este usuario",
      });
    }

    const result = await userService.getStreak(id);

    res.json(result);
  } catch (error) {
    console.error("Error al obtener la racha del usuario:", error);

    if (error.message === "Usuario no encontrado" || error.message === "NOT_FOUND") {
      return res.status(404).json({ error: "Usuario no encontrado" });
    }

    res.status(500).json({
      error: error.message || "Error al obtener la racha del usuario",
    });
  }
};

// Obtener actividad semanal del usuario
export const getWeeklyActivity = async (req, res) => {
  try {
    const { id } = req.params;
    const { week, year } = req.query;

    // Autorización: el usuario solo puede ver su propia actividad
    if (req.user.userId !== id) {
      return res.status(403).json({
        error: "No tienes permiso para ver la actividad de este usuario",
      });
    }

    const parsedWeek = week ? parseInt(week) : undefined;
    const parsedYear = year ? parseInt(year) : undefined;

    // Validar que week esté en el rango correcto si se proporciona
    if (parsedWeek && (parsedWeek < 1 || parsedWeek > 53)) {
      return res.status(400).json({
        error: "El número de semana debe estar entre 1 y 53",
      });
    }

    const result = await userService.getWeeklyActivity(
      id,
      parsedWeek,
      parsedYear
    );

    res.json(result);
  } catch (error) {
    console.error("Error al obtener actividad semanal del usuario:", error);

    if (error.message === "Usuario no encontrado") {
      return res.status(404).json({ error: error.message });
    }

    res.status(500).json({
      error: error.message || "Error al obtener actividad semanal del usuario",
    });
  }
};
