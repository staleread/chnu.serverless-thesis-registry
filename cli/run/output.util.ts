import { TextLogger } from "@infrastructure/logger/text.logger";

const logger = new TextLogger();

export function log(message: string): void {
  logger.info(message);
}

export function logError(message: string): void {
  logger.error(message);
}

export function section(title: string): void {
  process.stdout.write("\n");
  logger.info(`===== ${title} =====`);
}

export function print(text: string): void {
  process.stdout.write(text);
}

export function printError(text: string): void {
  process.stderr.write(text.endsWith("\n") ? text : `${text}\n`);
}
