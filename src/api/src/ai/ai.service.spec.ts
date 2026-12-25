import { Test, TestingModule } from '@nestjs/testing';
import { HttpException } from '@nestjs/common';
import { AiService } from './ai.service';
import { PrismaService } from '../prisma/prisma.service';

const mockGenerateContent = jest.fn();

jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn().mockImplementation(() => ({
    models: { generateContent: mockGenerateContent },
  })),
  Type: { OBJECT: 'OBJECT', ARRAY: 'ARRAY', STRING: 'STRING' },
}));

describe('AiService', () => {
  let service: AiService;
  const originalApiKey = process.env.GEMINI_API_KEY;

  beforeAll(() => {
    // Gemini is mocked above; the service only needs a key to construct.
    process.env.GEMINI_API_KEY = 'test-key';
  });

  afterAll(() => {
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
  });

  it('refuses to start without GEMINI_API_KEY', async () => {
    delete process.env.GEMINI_API_KEY;
    try {
      await expect(
        Test.createTestingModule({
          providers: [
            AiService,
            { provide: PrismaService, useValue: mockPrismaService },
          ],
        }).compile(),
      ).rejects.toThrow('GEMINI_API_KEY is not set');
    } finally {
      process.env.GEMINI_API_KEY = 'test-key';
    }
  });

  const mockBoard = {
    name: 'Sprint Board',
    tasks: [{ title: 'Existing task' }],
  };

  const mockTask = {
    title: 'Ship v2 launch',
    description: 'Get the mobile app ready for the v2 launch',
    subtasks: [{ text: 'Existing subtask' }],
  };

  const mockPrismaService = {
    user: {
      updateMany: jest.fn(),
      update: jest.fn(),
      findUnique: jest.fn(),
    },
    board: {
      findUnique: jest.fn(),
    },
    task: {
      findUnique: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockPrismaService.user.updateMany.mockResolvedValue({ count: 1 });
    mockPrismaService.user.findUnique.mockResolvedValue({
      aiGenerationCount: 1,
    });
    mockPrismaService.board.findUnique.mockResolvedValue(mockBoard);
    mockPrismaService.task.findUnique.mockResolvedValue(mockTask);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AiService,
        { provide: PrismaService, useValue: mockPrismaService },
      ],
    }).compile();

    service = module.get<AiService>(AiService);
  });

  describe('generateTaskSuggestions', () => {
    it('returns sanitized suggestions on a valid Gemini response', async () => {
      mockGenerateContent.mockResolvedValue({
        text: JSON.stringify({
          tasks: [
            {
              title: 'Write onboarding doc',
              description: 'Draft the v2 onboarding guide',
              priority: 'high',
              labels: ['design'],
            },
          ],
        }),
      });

      const result = await service.generateTaskSuggestions(
        'board-1',
        'plan onboarding',
        'user-1',
      );

      expect(result.suggestions).toHaveLength(1);
      expect(result.suggestions[0].title).toBe('Write onboarding doc');
      expect(result.usage).toEqual({ used: 1, limit: 3, remaining: 2 });
      expect(mockPrismaService.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'user-1', aiGenerationCount: { lt: 3 } },
        data: { aiGenerationCount: { increment: 1 } },
      });
    });

    it('drops malformed/oversized items instead of failing the whole request', async () => {
      mockGenerateContent.mockResolvedValue({
        text: JSON.stringify({
          tasks: [
            {
              title: 'Valid task',
              description: 'ok',
              priority: 'med',
              labels: ['bug'],
            },
            {
              title: '',
              description: 'missing title',
              priority: 'med',
              labels: [],
            },
            {
              title: 'Bad priority',
              description: 'x',
              priority: 'urgent',
              labels: [],
            },
            {
              title: 'Bad label',
              description: 'x',
              priority: 'low',
              labels: ['not-a-real-label'],
            },
          ],
        }),
      });

      const result = await service.generateTaskSuggestions(
        'board-1',
        'plan something',
        'user-1',
      );

      expect(result.suggestions).toHaveLength(1);
      expect(result.suggestions[0].title).toBe('Valid task');
    });

    it('throws 429 and never calls Gemini once the user has hit the limit', async () => {
      mockPrismaService.user.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.generateTaskSuggestions('board-1', 'plan something', 'user-1'),
      ).rejects.toThrow(HttpException);
      expect(mockGenerateContent).not.toHaveBeenCalled();
    });

    it('refunds the call if the board is not found', async () => {
      mockPrismaService.board.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.generateTaskSuggestions(
          'missing-board',
          'plan something',
          'user-1',
        ),
      ).rejects.toThrow('Board missing-board not found');

      expect(mockPrismaService.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { aiGenerationCount: { decrement: 1 } },
      });
    });

    it('refunds the call and throws BadGatewayException if Gemini errors', async () => {
      mockGenerateContent.mockRejectedValue(new Error('network blip'));

      await expect(
        service.generateTaskSuggestions('board-1', 'plan something', 'user-1'),
      ).rejects.toThrow('Failed to generate task suggestions');

      expect(mockPrismaService.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { aiGenerationCount: { decrement: 1 } },
      });
    });
  });

  describe('breakdownTask', () => {
    it('returns sanitized subtask suggestions on a valid Gemini response', async () => {
      mockGenerateContent.mockResolvedValue({
        text: JSON.stringify({
          subtasks: [{ text: 'Audit existing screens' }, { text: 'Write release notes' }],
        }),
      });

      const result = await service.breakdownTask('task-1', 'user-1');

      expect(result.subtasks).toHaveLength(2);
      expect(result.subtasks[0].text).toBe('Audit existing screens');
      expect(result.usage).toEqual({ used: 1, limit: 3, remaining: 2 });
      expect(mockPrismaService.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'user-1', aiGenerationCount: { lt: 3 } },
        data: { aiGenerationCount: { increment: 1 } },
      });
    });

    it('drops malformed/oversized items instead of failing the whole request', async () => {
      mockGenerateContent.mockResolvedValue({
        text: JSON.stringify({
          subtasks: [
            { text: 'Valid subtask' },
            { text: '' },
            { text: 'x'.repeat(121) },
          ],
        }),
      });

      const result = await service.breakdownTask('task-1', 'user-1');

      expect(result.subtasks).toHaveLength(1);
      expect(result.subtasks[0].text).toBe('Valid subtask');
    });

    it('throws 429 and never calls Gemini once the user has hit the limit', async () => {
      mockPrismaService.user.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.breakdownTask('task-1', 'user-1'),
      ).rejects.toThrow(HttpException);
      expect(mockGenerateContent).not.toHaveBeenCalled();
    });

    it('refunds the call if the task is not found', async () => {
      mockPrismaService.task.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.breakdownTask('missing-task', 'user-1'),
      ).rejects.toThrow('Task missing-task not found');

      expect(mockPrismaService.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { aiGenerationCount: { decrement: 1 } },
      });
    });

    it('refunds the call and throws BadGatewayException if Gemini errors', async () => {
      mockGenerateContent.mockRejectedValue(new Error('network blip'));

      await expect(
        service.breakdownTask('task-1', 'user-1'),
      ).rejects.toThrow('Failed to generate subtask suggestions');

      expect(mockPrismaService.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { aiGenerationCount: { decrement: 1 } },
      });
    });
  });

  describe('getUsage', () => {
    it('returns used/limit/remaining', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue({
        aiGenerationCount: 2,
      });
      const usage = await service.getUsage('user-1');
      expect(usage).toEqual({ used: 2, limit: 3, remaining: 1 });
    });
  });
});
