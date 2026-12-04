// Publik adress som länkar i rapporterna pekar på. Används i stället för window.location.origin så att
// en rapport som skapats på en vercel.app-adress (Preview eller Production) ändå får länkar till den riktiga domänen.
// Marknadsplatser nås via huvuddomänen med ?via=, så samma adress gäller även där.
// Kan åsidosättas med VITE_PUBLIC_SITE_URL (t.ex. i staging).
const fromEnv = (import.meta.env.VITE_PUBLIC_SITE_URL as string | undefined)?.trim().replace(/\/+$/, '');
export const PUBLIC_SITE_URL: string = fromEnv || 'https://uppdragsutbildning.nu';
