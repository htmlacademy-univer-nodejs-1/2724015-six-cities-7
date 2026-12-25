import { StatusCodes } from 'http-status-codes';
import { HttpError } from '../../libs/rest/http-error.js';
import { Request, Response } from 'express';
import { plainToInstance } from 'class-transformer';
import { inject, injectable } from 'inversify';
import { Component } from '../../container/component.js';
import { Controller } from '../../libs/rest/controller.js';
import { HttpMethod } from '../../libs/rest/route.interface.js';
import { toResponse, toResponseList } from '../../libs/rest/response.js';
import { ValidateDataMiddleware } from '../../libs/rest/validate-data.middleware.js';
import { ValidateObjectIdMiddleware } from '../../libs/rest/validate-object-id.middleware.js';
import { OfferQueryDto, PremiumQueryDto } from './offer-query.dto.js';
import { CreateOfferDto } from './create-offer.dto.js';
import { UpdateOfferDto } from './update-offer.dto.js';
import { City } from './offer.entity.js';
import { OfferService } from './offer.service.js';
import { OfferRdo, OfferSummaryRdo } from './rdo/offer.rdo.js';
import { DocumentExistsMiddleware } from '../../libs/rest/document-exists.middleware.js';
import { getUserId, requireAuth } from '../auth/auth.middleware.js';

@injectable()
export class OfferController extends Controller {
  constructor(
    @inject(Component.OfferService) private readonly offers: OfferService,
  ) {
    super();
    const offerExists = new DocumentExistsMiddleware(offers, 'id', 'params', 'Offer');
    const authorized = { execute: requireAuth };
    const id = new ValidateObjectIdMiddleware('id');
    const query = new ValidateDataMiddleware(OfferQueryDto, 'query');
    this.addRoute({ path: '/', method: HttpMethod.Get, handler: this.index, middleware: [query] });
    this.addRoute({ path: '/premium', method: HttpMethod.Get, handler: this.premium,
      middleware: [new ValidateDataMiddleware(PremiumQueryDto, 'query')] });
    this.addRoute({ path: '/favorites', method: HttpMethod.Get, handler: this.favorites, middleware: [authorized] });
    this.addRoute({ path: '/', method: HttpMethod.Post, handler: this.create,
      middleware: [authorized, new ValidateDataMiddleware(CreateOfferDto)] });
    this.addRoute({ path: '/:id', method: HttpMethod.Get, handler: this.show, middleware: [id, query, offerExists] });
    this.addRoute({ path: '/:id', method: HttpMethod.Patch, handler: this.update,
      middleware: [authorized, id, new ValidateDataMiddleware(UpdateOfferDto), offerExists] });
    this.addRoute({ path: '/:id', method: HttpMethod.Delete, handler: this.delete, middleware: [authorized, id, offerExists] });
    this.addRoute({ path: '/:id/favorite', method: HttpMethod.Post, handler: this.addFavorite, middleware: [authorized, id, offerExists] });
    this.addRoute({ path: '/:id/favorite', method: HttpMethod.Delete, handler: this.removeFavorite, middleware: [authorized, id, offerExists] });
  }

  private async index(request: Request, response: Response): Promise<void> {
    const count = request.query.count === undefined ? undefined : Number(request.query.count);
    this.ok(response, toResponseList(OfferSummaryRdo, await this.offers.find(count, response.locals.userId)));
  }

  private async premium(request: Request, response: Response): Promise<void> {
    this.ok(response, toResponseList(OfferSummaryRdo,
      await this.offers.findPremium(request.query.city as City, response.locals.userId)));
  }

  private async favorites(_request: Request, response: Response): Promise<void> {
    this.ok(response, toResponseList(OfferSummaryRdo, await this.offers.findFavorites(getUserId(response))));
  }

  private async show(request: Request, response: Response): Promise<void> {
    const offer = await this.offers.findById(request.params.id, response.locals.userId);
    if (!offer) {
      throw new HttpError(StatusCodes.NOT_FOUND, 'Offer not found');
    }
    this.ok(response, toResponse(OfferRdo, offer));
  }

  private async create(request: Request<Record<string, string>, unknown, CreateOfferDto>, response: Response): Promise<void> {
    const dto = plainToInstance(CreateOfferDto, request.body);
    this.created(response, toResponse(OfferRdo, await this.offers.create({ ...dto, author: getUserId(response) })));
  }

  private async update(request: Request<Record<string, string>, unknown, UpdateOfferDto>, response: Response): Promise<void> {
    const dto = plainToInstance(UpdateOfferDto, request.body);
    const offer = await this.offers.update(request.params.id, dto, getUserId(response));
    this.ok(response, toResponse(OfferRdo, offer));
  }

  private async delete(request: Request, response: Response): Promise<void> {
    await this.offers.delete(request.params.id, getUserId(response));
    this.noContent(response);
  }

  private async addFavorite(request: Request, response: Response): Promise<void> {
    this.ok(response, toResponse(OfferRdo, await this.offers.setFavorite({
      offerId: request.params.id, userId: getUserId(response), isFavorite: true,
    })));
  }

  private async removeFavorite(request: Request, response: Response): Promise<void> {
    this.ok(response, toResponse(OfferRdo, await this.offers.setFavorite({
      offerId: request.params.id, userId: getUserId(response), isFavorite: false,
    })));
  }
}
