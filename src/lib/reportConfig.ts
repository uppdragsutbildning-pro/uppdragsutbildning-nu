// Inställningar för rapporterna som kan behöva justeras utan större kodändring.

// Minsta antal svarande i en bransch innan branschjämförelsen visas i rapporten (anonymitet).
// Kan åsidosättas med VITE_INDUSTRY_BENCHMARK_MIN.
const envMin = Number(import.meta.env.VITE_INDUSTRY_BENCHMARK_MIN);
export const INDUSTRY_BENCHMARK_MIN: number = Number.isFinite(envMin) && envMin > 0 ? Math.floor(envMin) : 10;
