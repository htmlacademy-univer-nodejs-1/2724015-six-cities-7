import { Database } from '../libs/database/database.interface.js';
import { MongoDatabase } from '../libs/database/mongo-database.js';
import { UserService } from '../modules/user/user.service.js';
import { OfferService } from '../modules/offer/offer.service.js';
import { Container } from 'inversify';
import { Config } from '../libs/config/config.interface.js';
import { RestConfig } from '../libs/config/rest-config.js';
import { Logger } from '../libs/logger/logger.interface.js';
import { PinoLogger } from '../libs/logger/pino-logger.js';
import { Component } from './component.js';

export function createCliContainer(): Container {
  const container = new Container();

  container.bind<Logger>(Component.Logger).to(PinoLogger).inSingletonScope();
  container.bind<Config>(Component.Config).to(RestConfig).inSingletonScope();

  container.bind<Database>(Component.Database).to(MongoDatabase).inSingletonScope();
  container.bind<UserService>(Component.UserService).to(UserService).inSingletonScope();
  container.bind<OfferService>(Component.OfferService).to(OfferService).inSingletonScope();

  return container;
}
