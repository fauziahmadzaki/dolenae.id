import { Router } from "express";
import { appVersionController } from "../controllers/AppVersionController";

export const appVersionRouter = Router();

appVersionRouter.get("/", appVersionController.get);
