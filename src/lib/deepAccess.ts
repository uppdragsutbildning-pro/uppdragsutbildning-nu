import { useAuth } from '../contexts/AuthContext';
import { DEEP_REPORT_LOCKED } from './reportConfig';

// Vem som får se fördjupningen. Idag en global strömbrytare (DEEP_REPORT_LOCKED) där admin alltid har tillgång.
// Här kopplas senare en riktig aktivering in, till exempel en betalning eller ett datum per sparad rapport
// (ski_reports.deep_activated_at), utan att något annat i rapporten behöver ändras.
export function useDeepAccess(): boolean {
  const { profile } = useAuth();
  if (!DEEP_REPORT_LOCKED) return true;
  return profile?.role === 'admin';
}
