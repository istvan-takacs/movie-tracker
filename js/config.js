// Keys. TMDB and OMDb keys are public by design (read-only, rate-limited per
// key); Firebase config is not a secret either: Firestore rules protect data.
export { firebaseConfig, omdbApiKey } from '../firebase-config.js';
export const tmdbApiKey = 'c79a593d431f1406489c49f923bc042e';
