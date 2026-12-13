// Valida los workflows de GitHub Actions con actionlint si está instalado (en CI siempre corre).
// Instalación local: https://github.com/rhysd/actionlint/blob/main/docs/install.md
import { spawnSync } from 'node:child_process';

const found = spawnSync('actionlint', ['-version'], { stdio: 'ignore' });
if (found.error) {
  console.warn(
    'actionlint no está instalado: se omite (el CI lo corre). Instálalo para validar workflows en local.',
  );
  process.exit(0);
}
const res = spawnSync('actionlint', process.argv.slice(2), { stdio: 'inherit' });
process.exit(res.status ?? 1);
