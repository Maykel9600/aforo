import { BookingError } from '@aforo/booking';
import type { ProblemCode } from '@aforo/contracts';
import {
  Catch,
  HttpException,
  Inject,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Metrics } from '../telemetry/metrics.js';
import { isDatabaseUnavailable } from './database-unavailable.js';
import { AppError, toProblem } from './problem.js';

/** Errores 4xx de Nest o Fastify: ruta inexistente, JSON mal formado, cuerpo excesivo... */
function clientErrorStatus(error: unknown): number | null {
  const status =
    error instanceof HttpException
      ? error.getStatus()
      : error instanceof Error && 'statusCode' in error
        ? error.statusCode
        : null;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : null;
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  constructor(@Inject(Metrics) private readonly metrics: Metrics) {}

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();

    let appError: AppError;
    let status: number | undefined;
    if (error instanceof AppError) {
      appError = error;
    } else if (error instanceof BookingError) {
      appError = new AppError(error.code, error.details);
    } else {
      const clientStatus = clientErrorStatus(error);
      if (clientStatus === null) {
        // El detalle queda en el log; al cliente solo le llega el identificador.
        request.log.error({ err: error }, 'Error no controlado');
        appError = isDatabaseUnavailable(error)
          ? new AppError('unavailable', { retryAfterSeconds: 5 })
          : new AppError('internal_error');
      } else {
        const code: ProblemCode = clientStatus === 404 ? 'not_found' : 'request_error';
        appError = new AppError(code);
        status = clientStatus;
      }
    }
    this.metrics.problem(appError.code);
    const problem = toProblem(appError, request.id, status);
    const { retryAfterSeconds } = appError.details;
    if (retryAfterSeconds !== undefined) void reply.header('retry-after', retryAfterSeconds);
    void reply.status(problem.status).type('application/problem+json').send(problem);
  }
}
