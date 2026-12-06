// Keys. TMDB and OMDb keys are public by design (read-only, rate-limited per
// key); Firebase config is not a secret either: Firestore rules protect data.
export { firebaseConfig, omdbApiKey } from '../firebase-config.js';
export const tmdbApiKey = 'c79a593d431f1406489c49f923bc042e';

// The Cloudflare Worker that serves the release calendar and sends notifications (worker/).
export const workerUrl = 'https://movie-tracker.istvan-takacs.workers.dev';
// Public half of the notification signing key; written by `node worker/scripts/vapid-keys.mjs`.
export const vapidPublicKey = 'BC6dyB4JVK7ug6OX1RwHizK5GJ3gJrCwFKh1Pa_NA8mXPU_uA2iCaOB-pZYOocySudJT-bmrTHZwE2RJ2wufqHI';
