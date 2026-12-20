import { Global, Module } from "@nestjs/common";
import { ConfigModule as NestConfigModule } from "@nestjs/config";
import { validateEnv } from "../infra/required-env";

function validatedEnv(env: Record<string, unknown>): Record<string, unknown> {
  validateEnv();
  return env;
}

@Global()
@Module({
  imports: [NestConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validatedEnv })],
  providers: [{ provide: "APP_CONFIG_VALIDATION", useFactory: () => { validateEnv(); return true; } }],
})
export class ConfigModule {}
