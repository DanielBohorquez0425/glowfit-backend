import prisma from "../config/prismaClient.js";

export const incrementTokenVersion = async (userId) => {
  const user = await prisma.user.update({
    where: { id: userId },
    data: { token_version: { increment: 1 } },
    select: { token_version: true },
  });
  return user.token_version;
};

export const softDelete = async (id) => {
  return await prisma.user.update({
    where: { id },
    data: { deleted_at: new Date(), token_version: { increment: 1 } },
    select: { id: true, email: true, deleted_at: true },
  });
};

export const findTokenVersionById = async (id) => {
  const user = await prisma.user.findFirst({
    where: { id, deleted_at: null },
    select: { token_version: true },
  });
  return user?.token_version;
};

export const findRoleById = async (id) => {
  const user = await prisma.user.findFirst({
    where: { id, deleted_at: null },
    select: { role: true },
  });
  return user?.role;
};

export const findByEmail = async (email) => {
  return await prisma.user.findFirst({
    where: { email, deleted_at: null },
  });
};

export const getStreakState = async (userId) => {
  return await prisma.user.findFirst({
    where: { id: userId, deleted_at: null },
    select: { current_streak: true, last_streak_activation_date: true },
  });
};

export const updateStreakState = async (userId, { current_streak, last_streak_activation_date }) => {
  return await prisma.user.update({
    where: { id: userId },
    data: { current_streak, last_streak_activation_date },
    select: { current_streak: true, last_streak_activation_date: true },
  });
};

/**
 * Busca por email incluyendo usuarios eliminados. El email de una cuenta
 * eliminada sigue ocupado, así que el chequeo de duplicados al registrar
 * debe ver también esos registros.
 */
export const findByEmailIncludingDeleted = async (email) => {
  return await prisma.user.findUnique({
    where: { email },
    select: { id: true, deleted_at: true },
  });
};

// take: 2 is enough for the service to detect ambiguous (case-variant) emails.
export const findManyByEmailInsensitiveIncludingDeleted = async (email) => {
  return await prisma.user.findMany({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, deleted_at: true },
    take: 2,
  });
};

export const findByGoogleIdIncludingDeleted = async (googleId) => {
  return await prisma.user.findFirst({
    where: { google_id: googleId },
    select: { id: true, deleted_at: true },
  });
};

const userWithMembershipSelect = {
  id: true,
  email: true,
  password: true,
  name: true,
  last_name: true,
  date_of_birth: true,
  weight: true,
  height: true,
  bmi: true,
  gender: true,
  level: true,
  goal_id: true,
  created_at: true,
  updated_at: true,
  role: true,
  gym_membership: {
    select: {
      gym_id: true,
      status: true,
      gym_roles: true,
      active_role: true,
      plan: true,
      start_date: true,
      end_date: true,
      gyms: {
        select: {
          id: true,
          name: true,
          slug: true,
          logo_url: true,
          city: true,
        },
      },
    },
  },
};

export const findByEmailWithMembership = async (email) => {
  return await prisma.user.findFirst({
    where: { email, deleted_at: null },
    select: userWithMembershipSelect,
  });
};

export const findByGoogleIdWithMembership = async (googleId) => {
  return await prisma.user.findFirst({
    where: { google_id: googleId, deleted_at: null },
    select: userWithMembershipSelect,
  });
};

export const linkGoogleId = async (id, data) => {
  return await prisma.user.update({
    where: { id },
    data,
    select: { id: true },
  });
};

export const findByAppleIdIncludingDeleted = async (appleId) => {
  return await prisma.user.findFirst({
    where: { apple_id: appleId },
    select: { id: true, deleted_at: true },
  });
};

export const findByAppleIdWithMembership = async (appleId) => {
  return await prisma.user.findFirst({
    where: { apple_id: appleId, deleted_at: null },
    select: userWithMembershipSelect,
  });
};

export const linkAppleId = async (id, data) => {
  return await prisma.user.update({
    where: { id },
    data,
    select: { id: true },
  });
};

export const findAppleCredentials = async (id) => {
  return await prisma.user.findUnique({
    where: { id },
    select: { apple_id: true, apple_refresh_token: true },
  });
};

export const setAppleRefreshToken = async (id, refreshToken) => {
  return await prisma.user.update({
    where: { id },
    data: { apple_refresh_token: refreshToken },
    select: { id: true },
  });
};

export const create = async (data) => {
  return await prisma.user.create({
    data,
  });
};

export const findById = async (id) => {
  return await prisma.user.findFirst({
    where: { id, deleted_at: null },
    select: {
      id: true,
      email: true,
      name: true,
      last_name: true,
      date_of_birth: true,
      weight: true,
      height: true,
      bmi: true,
      gender: true,
      level: true,
      created_at: true,
      updated_at: true,
      role: true,
      gym_membership: {
        select: {
          gym_id: true,
          status: true,
          gym_roles: true,
          active_role: true,
          trainer_id: true,
          users_gym_memberships_trainer_idTousers: {
            select: {
              id: true,
              name: true,
              last_name: true,
              email: true,
            },
          },
          gyms: {
            select: {
              id: true,
              name: true,
              slug: true,
              logo_url: true,
              city: true,
            },
          },
        },
      },
    },
  });
};

export const findAll = async () => {
  return await prisma.user.findMany({
    where: { deleted_at: null },
    select: {
      id: true,
      email: true,
      name: true,
      last_name: true,
      date_of_birth: true,
      weight: true,
      height: true,
      bmi: true,
      gender: true,
      level: true,
      created_at: true,
      updated_at: true,
    },
  });
};

export const update = async (id, data) => {
  const { user_training_days, ...userData } = data;

  const updateData = { ...userData };

  if (user_training_days) {
    updateData.user_training_days = {
      deleteMany: {},
      create: user_training_days.create || [],
    };
  }
  return await prisma.user.update({
    where: { id },
    data: updateData,
    select: {
      id: true,
      email: true,
      name: true,
      last_name: true,
      date_of_birth: true,
      weight: true,
      height: true,
      bmi: true,
      gender: true,
      level: true,
      created_at: true,
      updated_at: true,
      role: true,
      goal_id: true,
      user_training_days: {
        select: {
          day_id: true,
          day: true,
        },
      },
      has_disability: true,
      disability_description: true,
    },
  });
};

export const goalExists = async (goalId) => {
  const goal = await prisma.goals.findUnique({ where: { id: goalId }, select: { id: true } });
  return goal !== null;
};

export const getUserActivity = async (userId, options = {}) => {
  const { limit = 10, offset = 0, startDate, endDate, month } = options;

  const where = {
    user_id: userId,
  };

  if (startDate || endDate || month) {
    where.completed_at = {};

    if (month) {
      const year = new Date().getFullYear();
      const monthStart = new Date(year, month - 1, 1);
      const monthEnd = new Date(year, month, 0, 23, 59, 59, 999);

      where.completed_at.gte = monthStart;
      where.completed_at.lte = monthEnd;
    }

    if (startDate) {
      where.completed_at.gte = new Date(startDate);
    }
    if (endDate) {
      where.completed_at.lte = new Date(endDate);
    }
  }

  const [completions, total] = await Promise.all([
    prisma.routine_completions.findMany({
      where,
      include: {
        routine: {
          select: {
            id: true,
            name: true,
            description: true,
            estimated_duration: true,
            level: true,
            goal: true,
          },
        },
      },
      orderBy: {
        completed_at: "desc",
      },
      take: parseInt(limit),
      skip: parseInt(offset),
    }),
    prisma.routine_completions.count({ where }),
  ]);

  return { completions, total };
};

/**
 * Activa una rutina específica para un día, desactivando todas las demás rutinas
 * activas del usuario para ese mismo día. Operación atómica con transacción.
 */
export const setActiveRoutineForDay = async (userId, day, routineId) => {
  return await prisma.$transaction(
    async (tx) => {
      // 1. Validar que la rutina existe, pertenece al usuario y tiene el día asignado
      const routine = await tx.routines.findFirst({
        where: {
          id: routineId,
          user_id: userId,
        },
        include: {
          routine_days: {
            where: { day_id: day },
          },
        },
      });

      if (!routine) {
        throw new Error("ROUTINE_NOT_FOUND");
      }

      if (routine.routine_days.length === 0) {
        throw new Error("ROUTINE_NOT_ASSIGNED_TO_DAY");
      }

      // 2. Obtener todas las rutinas del usuario que tienen este día asignado
      const routinesForDay = await tx.routines.findMany({
        where: {
          user_id: userId,
          routine_days: {
            some: { day_id: day },
          },
        },
        select: {
          id: true,
          is_active: true,
        },
      });

      const routineIdsToDeactivate = routinesForDay
        .filter((r) => r.id !== routineId && r.is_active === true)
        .map((r) => r.id);

      // 3. Desactivar todas las rutinas activas para este día (excepto la que activaremos)
      if (routineIdsToDeactivate.length > 0) {
        await tx.routines.updateMany({
          where: {
            id: { in: routineIdsToDeactivate },
          },
          data: {
            is_active: false,
            updated_at: new Date(),
          },
        });
      }

      // 4. Activar la rutina indicada
      await tx.routines.update({
        where: { id: routineId },
        data: {
          is_active: true,
          updated_at: new Date(),
        },
      });

      // 5. Construir la lista de rutinas afectadas
      const affectedRoutines = routinesForDay.map((r) => ({
        id: r.id,
        isActive: r.id === routineId,
      }));

      return {
        day,
        activatedRoutineId: routineId,
        affectedRoutines,
      };
    },
    {
      isolationLevel: "Serializable",
    },
  );
};

export const createPasswordResetCode = async (userId, hashedCode) => {
  await prisma.passwordResetCode.updateMany({
    where: { user_id: userId, used: false },
    data: { used: true },
  });

  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  return await prisma.passwordResetCode.create({
    data: { user_id: userId, code: hashedCode, expires_at: expiresAt },
  });
};

export const findActiveResetCode = async (userId) => {
  return await prisma.passwordResetCode.findFirst({
    where: {
      user_id: userId,
      used: false,
      expires_at: { gt: new Date() },
    },
    orderBy: { created_at: "desc" },
  });
};

export const markResetCodeAsUsed = async (id) => {
  return await prisma.passwordResetCode.update({
    where: { id },
    data: { used: true },
  });
};

export const updatePassword = async (userId, hashedPassword) => {
  return await prisma.user.update({
    where: { id: userId },
    data: { password: hashedPassword },
  });
};

// ── Password Setup Tokens ────────────────────────────────────────────────────

export const createPasswordSetupToken = async (userId, hashedToken) => {
  // Invalidar tokens previos del mismo usuario
  await prisma.passwordSetupToken.updateMany({
    where: { user_id: userId, used: false },
    data: { used: true },
  });

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 horas
  return await prisma.passwordSetupToken.create({
    data: { user_id: userId, token: hashedToken, expires_at: expiresAt },
  });
};

export const findValidPasswordSetupToken = async (hashedToken) => {
  return await prisma.passwordSetupToken.findFirst({
    where: {
      token: hashedToken,
      used: false,
      expires_at: { gt: new Date() },
    },
  });
};

export const markPasswordSetupTokenAsUsed = async (id) => {
  return await prisma.passwordSetupToken.update({
    where: { id },
    data: { used: true },
  });
};

export const updateUserRole = async (userId, role) => {
  const result = await prisma.user.update({
    where: { id: userId },
    data: { role },
  });
  return { id: result.id, email: result.email, role: result.role };
};

/**
 * Crea un admin de gym. El creatorId debe tener una membresía activa como GYM_ADMIN.
 * El nuevo usuario se asigna al mismo gym del creador.
 * Transacción atómica.
 */
export const createGymAdmin = async (creatorId, userData) => {
  return await prisma.$transaction(async (tx) => {
    // 1. Obtener la membresía del creador y verificar que sea GYM_ADMIN
    const creatorMembership = await tx.gym_memberships.findUnique({
      where: { user_id: creatorId },
      select: { gym_id: true, gym_roles: true },
    });

    if (!creatorMembership) {
      throw new Error("CREATOR_NO_MEMBERSHIP");
    }

    if (!creatorMembership.gym_roles.includes("GYM_ADMIN")) {
      throw new Error("NOT_GYM_ADMIN");
    }

    // 2. Verificar que el email no exista
    const existingUser = await tx.user.findUnique({
      where: { email: userData.email },
      select: { id: true },
    });

    if (existingUser) {
      throw new Error("USER_ALREADY_EXISTS");
    }

    // 3. Crear el usuario admin
    const user = await tx.user.create({
      data: {
        email: userData.email,
        password: userData.password,
        name: userData.name || null,
        last_name: userData.last_name || null,
        role: userData.role || "USER",
      },
    });

    // 4. Crear la membresía con rol GYM_ADMIN
    const membership = await tx.gym_memberships.create({
      data: {
        gym_id: creatorMembership.gym_id,
        user_id: user.id,
        status: "ACTIVE",
        plan: userData.plan || null,
        active_role: "GYM_ADMIN",
        gym_roles: ["GYM_ADMIN"],
        assigned_by: creatorId,
        notes: userData.notes || null,
      },
    });

    // 5. Obtener info del gym para retornar
    const gym = await tx.gyms.findUnique({
      where: { id: creatorMembership.gym_id },
      select: { id: true, name: true, slug: true },
    });

    return { user, gym, membership };
  }, {
    isolationLevel: "Serializable",
  });
};

export const getWeeklyActivity = async (userId, week, year) => {
  const weekStart = getWeekStart(week, year);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);
  weekEnd.setHours(23, 59, 59, 999);

  // Contar rutinas completadas en la semana
  const completedRoutines = await prisma.routine_completions.count({
    where: {
      user_id: userId,
      completed_at: {
        gte: weekStart,
        lte: weekEnd,
      },
    },
  });

  // Contar rutinas activas del usuario
  const activeRoutines = await prisma.routines.count({
    where: {
      user_id: userId,
      is_active: true,
    },
  });

  return {
    completedRoutines,
    activeRoutines,
    weekRange: {
      start: weekStart,
      end: weekEnd,
    },
  };
};

const getWeekStart = (week, year) => {
  const firstDayOfYear = new Date(year, 0, 1);
  let dayOfWeek = firstDayOfYear.getDay();

  dayOfWeek = dayOfWeek === 0 ? 7 : dayOfWeek;

  const firstMonday = new Date(year, 0, 1);
  if (dayOfWeek <= 4) {
    firstMonday.setDate(1 - dayOfWeek + 1);
  } else {
    firstMonday.setDate(1 + (8 - dayOfWeek));
  }

  // Calcular el lunes de la semana solicitada
  const weekStart = new Date(firstMonday);
  weekStart.setDate(firstMonday.getDate() + (week - 1) * 7);
  weekStart.setHours(0, 0, 0, 0);

  return weekStart;
};

export const findManyByEmails = async (emails) => {
  return await prisma.user.findMany({
    where: { email: { in: emails }, deleted_at: null },
    select: {
      id: true,
      email: true,
      name: true,
      last_name: true,
      created_at: true,
    },
  });
};
