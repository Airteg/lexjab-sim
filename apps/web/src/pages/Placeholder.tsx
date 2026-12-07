/** Tab «Серія» until stage 5 of the FSRS plan (series together with the report, decision 07.12). */
export function Placeholder({ what }: { what: string }) {
  return (
    <div className="placeholder">
      <p>
        <b>{what}</b> з'явиться на етапі 5 плану разом зі звітом (рішення 07.12).
      </p>
      <p className="muted">
        Рушій колоди з дедлайном уже працює (етап 4, ТЗ-05): один прогін — на сторінці «Прогін».
      </p>
    </div>
  );
}
