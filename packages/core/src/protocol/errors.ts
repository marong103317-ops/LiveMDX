// ref: docs/design/protocol.md §5.3
// Error code enum matching protocol spec

export type ErrorCode =
  | 'COMPILE_TIMEOUT'
  | 'MEMORY_LIMIT'
  | 'RESOURCE_EXCEEDS_LIMIT'
  | 'BLACKLISTED_MODULE'
  | 'PATH_TRAVERSAL'
  | 'MODULE_NOT_FOUND'
  | 'SYNTAX_ERROR';

export const ERROR_CODES: ErrorCode[] = [
  'COMPILE_TIMEOUT',
  'MEMORY_LIMIT',
  'RESOURCE_EXCEEDS_LIMIT',
  'BLACKLISTED_MODULE',
  'PATH_TRAVERSAL',
  'MODULE_NOT_FOUND',
  'SYNTAX_ERROR',
];
