/** Stage 0 of the FSRS plan removed the SM-2 runs; runs and series return with the FSRS deck engine. */
export function Placeholder({ what }: { what: string }) {
  return (
    <div className="placeholder">
      <p>
        <b>{what}</b> з'явиться разом із рушієм колоди FSRS (етап 4 плану).
      </p>
      <p className="muted">
        04.12.2026 алгоритм SM-2 виключено повністю: FSRS — єдиний алгоритм. Прогони й серії на старій черзі прибрано
        (етап 0). Модуль FSRS уже є в коді (ТЗ-03); перед рушієм колоди — генератор оцінок на основі R (етап 2).
      </p>
    </div>
  );
}
