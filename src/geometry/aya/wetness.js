// How wet a point of a strand is, in one number a texture holds: the film on it, how far it has dried since it was wet, and the salt its water had.
const DRIED = 255, SALTS = 63, FULL = 0.999;
/** `film`, `dried` and `salt`, each 0 to 1, in one number: the film behind the point, before it the other two */
export const wetTold = (film, dried, salt) => Math.floor(DRIED * dried) + (DRIED + 1) * Math.floor(SALTS * salt + 0.5) + FULL * film;
/** and out of it: { film, dried, salt } */
export const wetRead = (told) => { const whole = Math.floor(told), salts = Math.floor(whole / (DRIED + 1)); return { film: told - whole, dried: (whole - (DRIED + 1) * salts) / DRIED, salt: salts / SALTS }; };
/** the same in a shader, of either dialect */
export const wetCode = (film, dried, salt) => `(floor(${DRIED}.0 * ${dried}) + ${DRIED + 1}.0 * floor(${SALTS}.0 * ${salt} + 0.5) + ${FULL} * ${film})`;
export const saltCode = (told) => `(floor(${told} / ${DRIED + 1}.0) / ${SALTS}.0)`, driedCode = (told) => `((floor(${told}) - ${DRIED + 1}.0 * floor(${told} / ${DRIED + 1}.0)) / ${DRIED}.0)`;
