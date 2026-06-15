import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { InventoryServiceService } from './inventory-service.service';

@Controller()
export class InventoryServiceController {
  constructor(private readonly inventoryService: InventoryServiceService) {}

  @MessagePattern({ cmd: 'get_catalog' })
  async getCatalog(@Payload() data: { token: string }) {
    return this.inventoryService.getCatalog(data.token);
  }

  @MessagePattern({ cmd: 'register_product' })
  async registerProduct(@Payload() data: any) {
    return this.inventoryService.registerProduct(data);
  }

  @MessagePattern({ cmd: 'restock_item' })
  async restockItem(@Payload() data: any) {
    return this.inventoryService.restockItem(data);
  }

  @MessagePattern({ cmd: 'get_low_stock' })
  async getLowStock(@Payload() data: { token: string }) {
    return this.inventoryService.getLowStock(data.token);
  }

  @MessagePattern({ cmd: 'deduct_inventory' })
  async deductInventory(@Payload() data: { barcode: string; quantity_used: number; token: string }) {
    return this.inventoryService.deductInventory(data);
  }

  @MessagePattern({ cmd: 'get_deduction_report' })
  async getDeductionReport(@Payload() data: { startDate: string; endDate: string; token: string }) {
    return this.inventoryService.getDeductionReport(data);
  }
}