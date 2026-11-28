import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import { AuthService } from './auth.service';

// AuthService builds a real Supabase admin client as an eager class-field
// initializer (see auth.service.ts), so just instantiating it for a "should
// be defined" smoke test would otherwise try to construct a real
// @supabase/supabase-js client and throw "supabaseUrl is required." -- this
// "api" Jest project is a deliberately pure/fast unit project with no .env
// loading (unlike tests/integration's own globalSetup), so there's no real
// SUPABASE_URL here to use even if we wanted one. Mocking SupabaseFactory
// keeps this test true to that project's zero-external-dependency design
// instead of smuggling in a fake env var.
jest.mock('@app/common', () => ({
  ...jest.requireActual('@app/common'),
  SupabaseFactory: { createAdminClient: jest.fn().mockReturnValue({}) },
}));

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [AuthService],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
