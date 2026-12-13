/** Commits convencionales: feat|fix|test|docs|chore|ci|refactor(alcance): descripción */
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [
      1,
      'always',
      [
        'e2e',
        'api',
        'mobile',
        'visual',
        'a11y',
        'k6',
        'pages',
        'data',
        'config',
        'dashboard',
        'ci',
        'deps',
        'docs',
      ],
    ],
    'subject-case': [0],
  },
};
