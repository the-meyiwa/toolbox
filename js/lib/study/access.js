// A visibility hint is never permission to read private learning material.
import { adminRpc } from '../admin-access.js';
import { getCurrentUser } from '../supabase.js';

export async function requireStudyAccess() {
  const account = getCurrentUser()?.id;
  if (!account) throw new Error('Sign in with an account that has Study access.');
  const result = await adminRpc('study_access');
  if (!result?.authorized || getCurrentUser()?.id !== account) throw new Error('Study access is unavailable for this account.');
  return account;
}

export async function studyRpc(name, args = {}) {
  const account = getCurrentUser()?.id;
  if (!account || !/^study_[a-z_]+$/.test(name)) throw new Error('Study access is required.');
  let result;
  try { result = await adminRpc(name, args); }
  catch (error) { if(error.setup) throw new Error('Study database setup is incomplete. Apply supabase/study-curriculum.sql and supabase/study-learning.sql after their documented prerequisites.'); throw error; }
  if (getCurrentUser()?.id !== account) throw new Error('The account changed. Open Study again.');
  return result;
}
