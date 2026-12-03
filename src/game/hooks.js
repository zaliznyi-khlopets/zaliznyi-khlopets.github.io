// Точки расширения для S5 (тренировка, катсцена, финал в кабине, карточка результата). Описание — docs/GAME.md.
// S5 импортирует этот объект и подставляет свои функции; если функции нет — раннер работает как есть.
export const hooks = {
  /**
   * Перед стартом раннера, после нажатия «Біжимо» (звук уже разблокирован жестом).
   * Сюда встанут «Тренування» и катсцена «Нічний перекус». ctx.startKg можно поменять (точность тренировки = сброшенные кг).
   * @type {null | ((ctx: { runner: import('./runner.js').Runner, scene: import('three').Scene, camera: import('three').Camera,
   *                       renderer: import('three').WebGLRenderer, startKg: number, firstRun: boolean }) => Promise<void>)}
   */
  beforeRun: null,
  /**
   * Кирилл добежал до «Нового життя». Финальная сцена «Мрія машиніста» (кабина «Тарпана»).
   * Пока функции нет — показывается заглушка финала с результатом.
   * @type {null | ((result: RunResult, ctx: { runner, scene, camera, renderer }) => Promise<void>)}
   */
  finale: null,
  /**
   * Любой конец забега (поймал тренер, врезался, финиш) — после экрана результата. Для карточки сторис и достижений.
   * @type {Array<(result: RunResult & { reason: 'crash' | 'coach' | 'finish', record?: object }) => void>}
   */
  result: [],
};

/**
 * @typedef {{ seed: number, kg: number, weight: number, distance: number, durationMs: number, station: number,
 *             stats: { good: number, bad: number, burgers: number, junk: number, bumps: number, powers: number } }} RunResult
 */
