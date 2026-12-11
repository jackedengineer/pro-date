import { describe, expect, it } from 'vitest';

import { apiErrorResponseSchema } from '../src/api-error.js';
import { requestId } from './fixtures';

const buildResponse = (error: object = {}) => ({
  error: { code: 'NOT_FOUND', message: 'The requested resource was not found.', ...error },
  requestId,
});

describe('apiErrorResponseSchema', () => {
  it('accepts a safe machine-readable error', () => {
    expect(apiErrorResponseSchema.parse(buildResponse())).toEqual(buildResponse());
  });

  it('accepts bounded field validation details', () => {
    const response = buildResponse({
      code: 'VALIDATION_FAILED',
      details: [
        { code: 'invalid_format', message: 'Enter a valid phone number.', path: 'phoneNumber' },
      ],
      message: 'Check the highlighted fields.',
    });

    expect(apiErrorResponseSchema.parse(response)).toEqual(response);
  });

  it.each([
    { field: 'code', value: 'not found' },
    { field: 'message', value: '' },
  ])('rejects an invalid error $field', ({ field, value }) => {
    const response = buildResponse({ [field]: value });

    expect(apiErrorResponseSchema.safeParse(response).success).toBe(false);
  });

  it('strips internal diagnostics from the parsed error', () => {
    const response = buildResponse({ stack: 'Error at database.ts:42' });

    expect(apiErrorResponseSchema.parse(response).error).not.toHaveProperty('stack');
  });
});
