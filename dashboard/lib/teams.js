/** Equipos del dashboard (config/equipos.json) en la forma que usan el Worker, el servidor local y la página. */
import EQUIPOS from '../config/equipos.json' with { type: 'json' };

export const teamList = () =>
  EQUIPOS.equipos.map((t) => ({
    id: t.id,
    name: t.nombre,
    jira: t.jira,
    sprint: t.sprint,
    sample: !!t.muestra,
    testsRepo: t.testsRepo || null,
    snapshot: t.snapshot || null,
  }));
