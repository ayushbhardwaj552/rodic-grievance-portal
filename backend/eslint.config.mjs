import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    files: ['src/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node
      }
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Use ClockService.now() instead of new Date() outside clock module.'
        },
        {
          selector: "MemberExpression[object.name='Date'][property.name='now']",
          message: 'Use ClockService.now() instead of Date.now() outside clock module.'
        }
      ]
    }
  },
  {
    files: ['src/modules/clock/**/*.js', 'src/tests/**/*.js'],
    rules: {
      'no-restricted-syntax': 'off'
    }
  }
];
