import express from "express";
import {
  register,
  login,
  googleLogin,
  appleLogin,
  logout,
  getUsers,
  getProfile,
  updateUser,
  getUserById,
  getUserActivity,
  setActiveRoutine,
  getWeeklyActivity,
  getStreak,
  forgotPassword,
  verifyResetCode,
  resetPassword,
  setupPassword,
  switchActiveRole,
  createGymAdmin,
  assignTrainer,
  unassignTrainer,
  deleteUser,
} from "../controllers/userController.js";
import { listMyPayments } from "../controllers/gymPaymentController.js";
import { authenticateToken } from "../middlewares/authMiddleware.js";
import { authLimiter, googleAuthLimiter } from "../middlewares/rateLimitMiddleware.js";

const router = express.Router();

// rutas publicas con rate limiting estricto
router.post("/register", authLimiter, register);
router.post("/login", authLimiter, login);
router.post("/google", googleAuthLimiter, googleLogin);
router.post("/apple", googleAuthLimiter, appleLogin);
router.post("/forgot-password", authLimiter, forgotPassword);
router.post("/verify-reset-code", authLimiter, verifyResetCode);
router.post("/reset-password", authLimiter, resetPassword);
router.post("/setup-password", authLimiter, setupPassword);

// rutas privadas
router.post("/create-gym-admin", authenticateToken, createGymAdmin);
router.post("/logout", authenticateToken, logout);
router.get("/all-users", authenticateToken, getUsers);
router.get("/profile", authenticateToken, getProfile);
router.get("/profile/payments", authenticateToken, listMyPayments);
router.patch("/profile/switch-role", authenticateToken, switchActiveRole);
router.get("/:id/activity", authenticateToken, getUserActivity);
router.get("/:id/activity/weekly", authenticateToken, getWeeklyActivity);
router.get("/:id/streak", authenticateToken, getStreak);
router.get("/:id", authenticateToken, getUserById);
router.put("/:id", authenticateToken, updateUser);
router.patch("/:userId/active-routine", authenticateToken, setActiveRoutine);
// La autorización vive en el servicio: admite ADMIN/SUPERADMIN global y
// también al GYM_ADMIN del mismo gym que el miembro (dashboard web).
router.patch("/:userId/trainer", authenticateToken, assignTrainer);
router.delete("/:userId/trainer", authenticateToken, unassignTrainer);
router.delete("/:userId", authenticateToken, deleteUser);

export default router;
