import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS as P } from '@nexus/shared';
import { RequirePermissions } from '../../../common/permissions.decorator';
import { parseOrThrow } from '../../../common/zod';
import type { AuthenticatedRequest } from '../../identity/session.guard';
import {
  chatAttachmentUploadSchema, ChatAttachmentService, decodeChatAttachmentBase64, isInlineMedia,
} from './chat-attachment.service';

@ApiTags('ai')
@Controller('ai/chat')
@RequirePermissions(P.AI_ASSISTANT_USE)
export class ChatAttachmentController {
  constructor(private readonly attachments: ChatAttachmentService) {}

  @Post('attachments')
  upload(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(chatAttachmentUploadSchema, body);
    const buffer = decodeChatAttachmentBase64(input.contentBase64);
    return this.attachments.upload(req.session!, {
      fileName: input.fileName, mimeType: input.mimeType, buffer,
    }, { requestId: req.id, clientIp: req.ip });
  }

  @Get('attachments/:id/content')
  async content(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: { header: (name: string, value: string) => void },
  ) {
    const { row, buffer } = await this.attachments.content(req.session!, id);
    const inline = isInlineMedia(row.kind, row.mimeType);
    res.header('Content-Type', inline ? row.mimeType : 'application/octet-stream');
    res.header('X-Content-Type-Options', 'nosniff');
    res.header('Cache-Control', 'private, max-age=300');
    res.header(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="attachment"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
    );
    return buffer;
  }

  @Delete('attachments/:id')
  remove(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.attachments.remove(req.session!, id, { requestId: req.id, clientIp: req.ip });
  }
}
