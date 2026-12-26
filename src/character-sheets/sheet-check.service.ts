import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { SheetReport, checkSheets, reportLines } from './sheet-check';

/**
 * Al arrancar, cuando el compendio ya está sincronizado (onModuleInit va
 * antes), avisa en el registro de las fichas que guardan algo que ya no
 * existe. No cambia nada y nunca impide arrancar.
 */
@Injectable()
export class SheetCheckService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SheetCheckService.name);

  constructor(@InjectConnection() private readonly connection: Connection) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      const report = await this.check();
      for (const line of reportLines(report)) this.logger.warn(line);
      if (!report.affected.length) {
        this.logger.log(`Fichas al día con el compendio: ${report.total}.`);
      }
    } catch (error) {
      this.logger.error('No se han podido comprobar las fichas', error);
    }
  }

  check(): Promise<SheetReport> {
    return checkSheets(this.connection);
  }
}
