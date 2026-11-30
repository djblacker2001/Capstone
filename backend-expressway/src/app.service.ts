import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import { join } from 'path';
import { I18nContext, I18nService } from 'nestjs-i18n';

@Injectable()
export class AppService {
  constructor(private readonly i18n: I18nService) {}

  private get lang(): string {
    return I18nContext.current()?.lang || 'en';
  }

  private getImagesDir(): string | null {
    const possiblePaths = [
      join(__dirname, '..', 'uploads', 'images'),
      join(process.cwd(), 'uploads', 'images'),
    ];
    return possiblePaths.find((p) => fs.existsSync(p)) || null;
  }

  async getAllUploadedFiles(): Promise<string[]> {
    const dirPath = this.getImagesDir();
    if (!dirPath) {
      return [];
    }

    try {
      return fs.readdirSync(dirPath);
    } catch {
      return [];
    }
  }

  async getFile(filename: string): Promise<string> {
    const dirPath = this.getImagesDir();
    if (!dirPath) {
      throw new NotFoundException(
        this.i18n.t('upload.NOT_FOUND', { lang: this.lang }),
      );
    }

    const filePath = join(dirPath, filename);
    if (!fs.existsSync(filePath)) {
      throw new NotFoundException(
        this.i18n.t('upload.NOT_FOUND', { lang: this.lang }),
      );
    }
    return filePath;
  }

  async deleteImage(filename: string) {
    const filePath = await this.getFile(filename);

    try {
      fs.unlinkSync(filePath);
      return {
        success: true,
        message: this.i18n.t('upload.DELETE_SUCCESS', {
          lang: this.lang,
          args: { filename },
        }),
      };
    } catch (error: any) {
      throw new BadRequestException(
        this.i18n.t('upload.DELETE_ERROR', {
          lang: this.lang,
          args: { error: error.message },
        }),
      );
    }
  }
}