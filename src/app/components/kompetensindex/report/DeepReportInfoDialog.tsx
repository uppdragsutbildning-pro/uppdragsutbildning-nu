import { Lock } from 'lucide-react';
import { ADVISORY_BOOKING_URL, ADVISORY_LABEL } from '../../../../lib/advisory';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../ui/dialog';

// Förklarar att fördjupningsrapporten (PDF) är en betald funktion. Betalning i plattformen finns ännu inte,
// så dialogen säger det rakt ut och pekar på rådgivning (bara på den öppna plattformen, partnermarknadsplatser är vitmärkta).
export function DeepReportInfoDialog({ open, onOpenChange, showAdvisory }: {
  open: boolean; onOpenChange: (o: boolean) => void; showAdvisory: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="ub-theme sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Lock className="w-4 h-4" aria-hidden="true" />Fördjupningsrapporten är en betald funktion</DialogTitle>
          <DialogDescription>
            Fördjupningen (cirka 20 sidor, PDF) går igenom varje dimension, risker och möjligheter, prioritering och kompetenser per roll.
            Den kräver betalning utöver registreringen. Betalning direkt i plattformen är inte tillgänglig ännu.
            {showAdvisory ? ' Boka en kostnadsfri rådgivning så hjälper vi dig att få fördjupningen.' : ' Kontakta oss så hjälper vi dig att få fördjupningen.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-3">
          {showAdvisory && (
            <a href={ADVISORY_BOOKING_URL} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-[12px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold transition-colors">
              {ADVISORY_LABEL}
            </a>
          )}
          <button type="button" onClick={() => onOpenChange(false)}
            className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-[12px] border border-[var(--border)] text-sm font-medium text-[var(--fg)] hover:bg-[var(--chip-bg)]">
            Stäng
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
