import { createZodDto } from 'nestjs-zod';
import { guideWriteSchema, guidePatchSchema, guideLinksSchema, guideMediaSchema, guideImportRequestSchema } from '@trek/shared';
export class GuideDto extends createZodDto(guideWriteSchema) {}
export class GuidePatchDto extends createZodDto(guidePatchSchema) {}
export class GuideLinksDto extends createZodDto(guideLinksSchema) {}
export class GuideMediaDto extends createZodDto(guideMediaSchema) {}
export class GuideImportDto extends createZodDto(guideImportRequestSchema) {}
