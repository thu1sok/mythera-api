/** Una sala por partida del día: lo que se comparte en vivo es la tarde, no la campaña. */
export const gameDayRoom = (gameDayId: string) => `game-day:${gameDayId}`;

/**
 * Sala de aviso por campaña: solo sirve para que quien tenga la campaña abierta se entere
 * de que se ha abierto (o cerrado) una partida. No viaja nada más por aquí.
 */
export const campaignRoom = (campaignId: string) => `campaign:${campaignId}`;

/** Cada cuenta, con todas sus pestañas: para avisos que son solo para alguien. */
export const userRoom = (userId: string) => `user:${userId}`;
/** Las conexiones de una persona dentro de una partida: para mandarle otra cosa que al resto de la mesa. */
export const gameDayMemberRoom = (gameDayId: string, userId: string) => `${gameDayRoom(gameDayId)}:${userRoom(userId)}`;
