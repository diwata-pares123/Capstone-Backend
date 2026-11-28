import {
  Controller,
  Post,
  Patch,
  Get,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  Inject,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { RolesGuard, Roles } from '@app/common';
import { CreateInquiryDto } from './dto/inquiries/create-inquiry.dto';
import { AnswerInquiryDto } from './dto/inquiries/answer-inquiry.dto';
import { MarkInquiriesNotifiedDto } from './dto/inquiries/mark-inquiries-notified.dto';
import {
  CreateInquiryResponseDto,
  ListInquiriesResponseDto,
} from './dto/inquiries/inquiry-responses.dto';

// Thin proxy to the QR Tracking microservice, same pattern as every other
// "ownerless feature" this session. Real backing store for PawBot's
// "a staff member will assist you soon" escalation -- previously 100%
// local (inquiryStore.js).
@ApiTags('Client Inquiries')
@Controller('inquiries')
export class InquiriesGatewayController {
  constructor(@Inject('QR_SERVICE') private readonly qrClient: ClientProxy) {}

  // No auth guard, deliberately -- matches the local version's own
  // behavior (addInquiry took no token, callable by a guest). owner_id
  // stays null for every caller today since nothing currently sends an
  // authenticated request here; add optional token-based owner_id
  // resolution if/when a real authenticated creation flow is wired in.
  @Post()
  @ApiOperation({ summary: 'Submit a client inquiry PawBot could not answer.' })
  @ApiResponse({ status: 201, type: CreateInquiryResponseDto })
  async create(@Body() body: CreateInquiryDto) {
    return this.qrClient.send({ cmd: 'create_inquiry' }, body);
  }

  @Get()
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 2, 5)
  @ApiOperation({
    summary: 'List client inquiries, newest first. Staff only.',
  })
  @ApiQuery({ name: 'status', required: false, enum: ['unanswered', 'answered'] })
  @ApiResponse({ status: 200, type: ListInquiriesResponseDto })
  async list(@Query('status') status?: string) {
    return this.qrClient.send({ cmd: 'list_inquiries' }, { status });
  }

  @Patch(':inquiry_id/answer')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 2, 5)
  @ApiOperation({ summary: 'Reply to a client inquiry. Staff only.' })
  @ApiResponse({ status: 200 })
  async answer(
    @Request() req: any,
    @Param('inquiry_id') inquiryId: string,
    @Body() body: AnswerInquiryDto,
  ) {
    return this.qrClient.send(
      { cmd: 'answer_inquiry' },
      { inquiryId, reply: body.reply, answeredBy: req.user.user_id },
    );
  }

  // Lets the client's own device ack it has shown a reply -- any
  // authenticated role, no ownership check (same posture the local
  // version had: zero access control on this one).
  @Patch('notified')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(1, 2, 3, 4, 5)
  @ApiOperation({ summary: 'Mark inquiries as seen by the client.' })
  @ApiResponse({ status: 200 })
  async markNotified(@Body() body: MarkInquiriesNotifiedDto) {
    return this.qrClient.send(
      { cmd: 'mark_inquiries_notified' },
      { inquiryIds: body.inquiry_ids },
    );
  }
}
