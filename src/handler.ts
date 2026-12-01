import type { S3Handler } from "aws-lambda";
import type { Logger } from "./common/logger/json.logger";
import type { ThesisImportService } from "./records/thesis-import.service";
import { parseS3Event } from "./s3/s3-event.parser";

export function createHandler(
  importer: Pick<ThesisImportService, "importFileOnce">,
  logger: Logger,
): S3Handler {
  return async (event) => {
    logger.info("s3 event received", { event });

    for (const object of parseS3Event(event)) {
      await importer.importFileOnce(object);
    }
  };
}
