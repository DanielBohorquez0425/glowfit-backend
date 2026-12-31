import * as invitationService from "../services/invitationService.js";

export const sendInvitation = async (req, res) => {
  try {
    const { email, gym_id } = req.body;
    const invitation = await invitationService.sendInvitation({
      email,
      gym_id,
    });
    res.status(201).json({
      message: "Invitación enviada exitosamente",
      success: true,
      data: invitation,
    });
  } catch (error) {
    if (error.message === "INVITATION_ALREADY_EXISTS") {
      return res.status(409).json({
        message: "Error enviando invitación",
        success: false,
        // Clients match on this text too, so it must not change.
        error: "Este usuario ya ha sido invitado a este gimnasio",
        code: "INVITATION_ALREADY_EXISTS",
      });
    }
    res.status(500).json({
      message: "Error enviando invitación",
      success: false,
      error: error.message,
    });
  }
};

export const acceptInvitation = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ message: "ID requerido", success: false });
    }
    const result = await invitationService.acceptInvitation(
      id,
      req.user.userId,
    );
    res.status(200).json({
      message: "Invitación aceptada exitosamente",
      success: true,
      data: {
        invitation: result.invitation,
        membership: result.membership,
      },
    });
  } catch (error) {
    if (error.message === "INVITATION_NOT_FOUND") {
      return res.status(404).json({
        message: "Invitación no encontrada",
        success: false,
      });
    }
    if (error.message === "NOT_INVITEE") {
      return res.status(403).json({
        message: "Esta invitación pertenece a otro usuario",
        success: false,
      });
    }
    if (error.message === "INVITATION_ALREADY_PROCESSED") {
      return res.status(409).json({
        message: "La invitación ya fue procesada anteriormente",
        success: false,
      });
    }
    if (error.message === "INVITATION_EXPIRED") {
      return res.status(410).json({
        message: "La invitación expiró",
        success: false,
      });
    }
    if (error.message === "USER_NOT_FOUND") {
      return res.status(404).json({
        message: "Usuario no encontrado",
        success: false,
      });
    }
    if (error.message === "USER_ALREADY_MEMBER") {
      return res.status(409).json({
        message: "El usuario ya es miembro de un gimnasio",
        success: false,
      });
    }
    res.status(500).json({
      message: "Error aceptando invitación",
      success: false,
      error: error.message,
    });
  }
};

export const resendInvitation = async (req, res) => {
  try {
    const { gymId, id } = req.params;
    const invitation = await invitationService.resendInvitation(gymId, id);
    res.status(200).json({ success: true, data: invitation });
  } catch (error) {
    // P2023: the id is not a valid UUID, so no such invitation exists.
    if (error.message === "INVITATION_NOT_FOUND" || error.code === "P2023") {
      return res.status(404).json({
        message: "Invitación no encontrada",
        success: false,
      });
    }
    if (error.message === "INVITATION_NOT_EXPIRED") {
      return res.status(409).json({
        message: "Solo se puede reenviar una invitación pendiente y vencida",
        success: false,
      });
    }
    console.error("resendInvitation failed:", error);
    res.status(500).json({
      message: "Error reenviando invitación",
      success: false,
    });
  }
};

export const getInvitationsByUserEmail = async (req, res) => {
  try {
    const { email } = req.user;
    const invitations = await invitationService.getInvitationsByUserEmail(email);
    res.status(200).json({
      success: true,
      data: invitations,
    });
  } catch (error) {
    res.status(500).json({
      message: "Error obteniendo invitaciones",
      success: false,
      error: error.message,
    });
  }
};


export const listGymInvitations = async (req, res) => {
  try {
    const { gymId } = req.params;
    const { status, page, limit } = req.query;

    const parsedPage = page === undefined ? undefined : Number(page);
    if (parsedPage !== undefined && (!Number.isSafeInteger(parsedPage) || parsedPage < 1)) {
      return res.status(400).json({
        message: "page debe ser un entero positivo",
        success: false,
      });
    }

    const parsedLimit = limit === undefined ? undefined : Number(limit);
    if (parsedLimit !== undefined && (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100)) {
      return res.status(400).json({
        message: "limit debe ser un entero entre 1 y 100",
        success: false,
      });
    }

    const result = await invitationService.getGymInvitations(gymId, {
      status: status ? String(status).toUpperCase() : undefined,
      page: parsedPage,
      limit: parsedLimit,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    if (error.message === "INVALID_STATUS") {
      return res.status(400).json({
        message: "status inválido. Valores permitidos: PENDING, ACCEPTED, REJECTED",
        success: false,
      });
    }
    console.error("listGymInvitations failed:", error);
    res.status(500).json({
      message: "Error obteniendo el historial de invitaciones",
      success: false,
      error: error.message,
    });
  }
};
