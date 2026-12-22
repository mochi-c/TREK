import { Body, Controller, Delete, Get, Headers, HttpException, Param, Post, Put, Res, UploadedFiles, UseInterceptors, UseGuards } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { GUIDE_MEDIA_MAX, GUIDE_PHOTO_BYTES_MAX, guideImportResponseSchema, guideResponseSchema, guidesStateSchema, successResponseSchema } from '@trek/shared';
import { JwtAuthGuard } from '../auth-core/jwt-auth.guard';
import { ResponseContract } from '../common/response-contract';
import { toRowId } from '../common/row-id';
import { RequirePermission, TripAccessGuard } from '../permissions/trip-access.guard';
import { GuideDto, GuidePatchDto, GuideLinksDto, GuideMediaDto, GuideImportDto } from './guides.dto';
import { GuidesImportService } from './guides-import.service';
import { GuidesService } from './guides.service';
import { StorageService } from '../storage/storage.service';
import { StorageNotFoundError } from '../storage/storage.types';

const rowId = (value: string) => {
  const id = toRowId(value);
  if (id === null) throw new HttpException({ error: 'Guide not found' }, 404);
  return id;
};
@Controller('api/trips/:tripId/guides')
@UseGuards(JwtAuthGuard, TripAccessGuard)
export class GuidesController {
  constructor(private readonly guides: GuidesService, private readonly storage: StorageService, private readonly imports: GuidesImportService) {}
  @Post('import')
  @RequirePermission('guide_edit')
  @ResponseContract(guideImportResponseSchema)
  previewImport(@Body() data: GuideImportDto) { return this.imports.preview(data.text); }
  @Post('media')
  @RequirePermission('guide_edit')
  @UseInterceptors(FilesInterceptor('photos', GUIDE_MEDIA_MAX, { limits: { fileSize: GUIDE_PHOTO_BYTES_MAX, fieldSize: 2 * 1024 * 1024, fields: 1 } }))
  @ResponseContract(guideResponseSchema)
  async createMedia(@Param('tripId') trip: string, @Body() data: GuideMediaDto,
    @UploadedFiles() files: Express.Multer.File[], @Headers('x-socket-id') socket?: string) {
    const guide = await this.guides.saveMedia(rowId(trip), null, data.data, files ?? []);
    this.guides.broadcast(rowId(trip), socket);
    return { guide };
  }
  @Put(':id/media')
  @RequirePermission('guide_edit')
  @UseInterceptors(FilesInterceptor('photos', GUIDE_MEDIA_MAX, { limits: { fileSize: GUIDE_PHOTO_BYTES_MAX, fieldSize: 2 * 1024 * 1024, fields: 1 } }))
  @ResponseContract(guideResponseSchema)
  async updateMedia(@Param('tripId') trip: string, @Param('id') id: string, @Body() data: GuideMediaDto,
    @UploadedFiles() files: Express.Multer.File[], @Headers('x-socket-id') socket?: string) {
    const guide = await this.guides.saveMedia(rowId(trip), rowId(id), data.data, files ?? []);
    this.guides.broadcast(rowId(trip), socket);
    return { guide };
  }
  @Get(':id/photos/:photoId')
  async photo(@Param('tripId') trip: string, @Param('id') id: string, @Param('photoId') photoId: string, @Res() res: Response) {
    const photo = await this.guides.photo(rowId(trip), rowId(id), photoId);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try { await this.storage.sendToResponse('files', photo.key, res, { contentType: photo.mime }); }
    catch (error) {
      if (error instanceof StorageNotFoundError && !res.headersSent) throw new HttpException({ error: 'Guide photo not found' }, 404);
      throw error;
    }
  }
  @Get()
  @ResponseContract(guidesStateSchema)
  state(@Param('tripId') trip: string) { return this.guides.state(rowId(trip)); }
  @Get(':id')
  @ResponseContract(guideResponseSchema)
  async get(@Param('tripId') trip: string, @Param('id') id: string) {
    return { guide: await this.guides.get(rowId(trip), rowId(id)) };
  }
  @Post()
  @RequirePermission('guide_edit')
  @ResponseContract(guideResponseSchema)
  async create(@Param('tripId') trip: string, @Body() data: GuideDto, @Headers('x-socket-id') socket?: string) {
    const guide = await this.guides.save(rowId(trip), null, data);
    this.guides.broadcast(rowId(trip), socket);
    return { guide };
  }
  @Put(':id')
  @RequirePermission('guide_edit')
  @ResponseContract(guideResponseSchema)
  async update(@Param('tripId') trip: string, @Param('id') id: string, @Body() data: GuidePatchDto, @Headers('x-socket-id') socket?: string) {
    const guide = await this.guides.save(rowId(trip), rowId(id), data);
    this.guides.broadcast(rowId(trip), socket);
    return { guide };
  }
  @Put(':id/places')
  @RequirePermission('guide_edit')
  @ResponseContract(guideResponseSchema)
  async links(@Param('tripId') trip: string, @Param('id') id: string, @Body() data: GuideLinksDto, @Headers('x-socket-id') socket?: string) {
    return this.update(trip, id, data, socket);
  }
  @Delete(':id')
  @RequirePermission('guide_edit')
  @ResponseContract(successResponseSchema)
  async remove(@Param('tripId') trip: string, @Param('id') id: string, @Headers('x-socket-id') socket?: string) {
    await this.guides.remove(rowId(trip), rowId(id));
    this.guides.broadcast(rowId(trip), socket);
    return { success: true };
  }
}
