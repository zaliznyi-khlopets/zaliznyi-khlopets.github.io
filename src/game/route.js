// Маршрут забігу: одне джерело для екранів (main.js, без three) і світу (world.js, палітри станцій).
export const ROUTE = [
  { name: 'Лозова', at: 0, gen: 'Лозової' },
  { name: 'Харків', at: 1000, gen: 'Харкова' },
  { name: 'Київ', at: 2200, gen: 'Києва' },
  { name: 'Нове життя', at: 3400, gen: 'Нового життя' },
];
export const FINISH_AT = ROUTE[ROUTE.length - 1].at;
