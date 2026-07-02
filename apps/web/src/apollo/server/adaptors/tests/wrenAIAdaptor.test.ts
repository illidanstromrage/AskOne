import axios from 'axios';
import { WrenAIAdaptor } from '../wrenAIAdaptor';
import {
  RecommendationQuestionsInput,
  RecommendationQuestionStatus,
} from '@server/models/adaptor';
import { Manifest } from '../../mdl/type';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

const sampleManifest: Manifest = {
  models: [
    {
      name: 'model1',
      columns: [
        {
          name: 'column1',
          type: 'string',
          isCalculated: false,
        },
      ],
    },
  ],
};

describe('WrenAIAdaptor', () => {
  const baseEndpoint = 'http://test-endpoint';
  let adaptor: WrenAIAdaptor;

  beforeEach(() => {
    adaptor = new WrenAIAdaptor({ wrenAIBaseEndpoint: baseEndpoint });
    jest.clearAllMocks();
  });

  describe('ask', () => {
    it('should pass project-scoped core ask options to AI service', async () => {
      mockedAxios.post.mockResolvedValueOnce({ data: { query_id: 'ask-123' } });

      const result = await adaptor.ask({
        query: 'How many orders are there?',
        deployId: 'deploy-hash',
        projectId: 23,
        enableColumnPruning: true,
        useDryPlan: true,
        allowDryPlanFallback: false,
        customInstruction: 'Use fiscal calendar.',
        tables: ['askdata_pg_stock_demo_daily_prices'],
        configurations: {
          language: 'Simplified Chinese',
        },
      });

      expect(result).toEqual({ queryId: 'ask-123' });
      expect(mockedAxios.post).toHaveBeenCalledWith(`${baseEndpoint}/v1/asks`, {
        query: 'How many orders are there?',
        mdl_hash: 'deploy-hash',
        id: 'deploy-hash',
        projectId: '23',
        project_id: '23',
        histories: [],
        configuration: {
          language: 'Simplified Chinese',
        },
        configurations: {
          language: 'Simplified Chinese',
        },
        enable_column_pruning: true,
        use_dry_plan: true,
        allow_dry_plan_fallback: false,
        custom_instruction: 'Use fiscal calendar.',
        tables: ['askdata_pg_stock_demo_daily_prices'],
      });
    });
  });

  describe('generateRecommendationQuestions', () => {
    const mockInput: RecommendationQuestionsInput = {
      manifest: sampleManifest,
      previousQuestions: ['What is sales by region?'],
      projectId: 'project-123',
      maxQuestions: 5,
      maxCategories: 3,
      configuration: {
        language: 'English',
      },
    };

    it('should successfully generate recommendation questions', async () => {
      const mockQueryId = 'query-123';
      mockedAxios.post.mockResolvedValueOnce({ data: { id: mockQueryId } });

      const result = await adaptor.generateRecommendationQuestions(mockInput);

      expect(result).toEqual({ queryId: mockQueryId });
      expect(mockedAxios.post).toHaveBeenCalledWith(
        `${baseEndpoint}/v1/question-recommendations`,
        {
          mdl: JSON.stringify(mockInput.manifest),
          previous_questions: mockInput.previousQuestions,
          project_id: mockInput.projectId,
          max_questions: mockInput.maxQuestions,
          max_categories: mockInput.maxCategories,
          configuration: mockInput.configuration,
        },
      );
    });

    it('should handle errors when generating recommendation questions', async () => {
      const errorMessage = 'Network error';
      mockedAxios.post.mockRejectedValueOnce(new Error(errorMessage));

      await expect(
        adaptor.generateRecommendationQuestions(mockInput),
      ).rejects.toThrow(errorMessage);
    });
  });

  describe('getRecommendationQuestionsResult', () => {
    const queryId = 'query-123';

    it('should successfully get recommendation questions result', async () => {
      const mockResponse = {
        status: 'FINISHED',
        response: {
          questions: [
            {
              question: 'What is the total revenue?',
              explanation: 'This shows overall business performance',
              category: 'Revenue',
            },
          ],
        },
      };

      mockedAxios.get.mockResolvedValueOnce({ data: mockResponse });

      const result = await adaptor.getRecommendationQuestionsResult(queryId);

      expect(result).toEqual({
        status: RecommendationQuestionStatus.FINISHED,
        error: null,
        ...mockResponse,
      });
      expect(mockedAxios.get).toHaveBeenCalledWith(
        `${baseEndpoint}/v1/question-recommendations/${queryId}`,
      );
    });

    it('should handle errors when getting recommendation questions result', async () => {
      const errorMessage = 'Network error';
      mockedAxios.get.mockRejectedValueOnce(new Error(errorMessage));

      await expect(
        adaptor.getRecommendationQuestionsResult(queryId),
      ).rejects.toThrow(errorMessage);
    });
  });
});
