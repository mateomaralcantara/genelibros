/**
 * Forma mínima de un error capturado en un `catch`. En TypeScript el valor capturado es
 * `unknown`; este tipo describe los campos que el código lee de forma habitual
 * (mensaje, código, estado HTTP) sin recurrir a `any`.
 */
export type ErrorLike = {
  message?: string;
  name?: string;
  code?: string | number;
  status?: number;
  statusCode?: number;
  stack?: string;
  details?: unknown;
  [key: string]: unknown;
};
