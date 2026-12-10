import { Module } from '@nestjs/common';
import { IpcController } from '../presentation/ipc/IpcController.js';
import { UpdateController } from '../presentation/ipc/UpdateController.js';
import { ApplicationModule } from './application.module.js';
import { InfrastructureModule } from './infrastructure.module.js';

@Module({
  imports: [ApplicationModule, InfrastructureModule],
  providers: [IpcController, UpdateController],
})
export class PresentationModule {}
