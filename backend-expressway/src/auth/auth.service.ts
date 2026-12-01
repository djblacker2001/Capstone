import { Injectable, BadRequestException, OnModuleInit, NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';
import * as nodemailer from 'nodemailer';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { I18nContext, I18nService } from 'nestjs-i18n';

@Injectable()
export class AuthService implements OnModuleInit {
  private transporter!: nodemailer.Transporter;

  constructor(
    private jwtService: JwtService,
    private usersService: UsersService,
    private readonly i18n: I18nService,
  ) { }

  private get lang(): string {
    return I18nContext.current()?.lang || 'en';
  }

  onModuleInit() {
    this.transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user: process.env.EMAIL_USER || 'hoangvu222001@gmail.com',
        pass: process.env.EMAIL_PASS || 'qgkkcdqyxvajxceg',
      },
      tls: {
        rejectUnauthorized: false,
      },
    });

    this.transporter.verify((error) => {
      if (error) {
        console.error('SMTP Connection Error:', error.message);
      } else {
        console.log('SMTP Server is ready to send emails');
      }
    });
  }

  async validateUser(username: string, pass: string): Promise<any> {
    const user = await this.usersService.findByUsername(username);
    if (!user) {
      return null;
    }
    if (!user.IsActive) {
      throw new BadRequestException(
        this.i18n.t('auth.ACCOUNT_NOT_ACTIVE', { lang: this.lang }) ||
        'Tài khoản chưa được kích hoạt. Vui lòng kiểm tra email!'
      );
    }
    let isMatch = false;
    const isHashed = user.Password.startsWith('$2b$') || user.Password.startsWith('$2a$');
    if (isHashed) {
      isMatch = await bcrypt.compare(pass, user.Password);
    } else {
      isMatch = (user.Password === pass);
      if (isMatch) {
        const salt = await bcrypt.genSalt(10);
        const newHashedPassword = await bcrypt.hash(pass, salt);
        await this.usersService.updatePassword(user.UserId, newHashedPassword);
      }
    }

    if (isMatch) {
      const plainUser = Object.assign({}, user);
      const { Password, ...result } = plainUser;

      return result;
    }
    return null;
  }

  async register(data: any) {
    const inputUsername = data.Username || data.username;
    const inputEmail = data.Email || data.email;
    const inputPassword = data.Password || data.password;
    const inputRole = data.Role || data.role || 'user';

    const existUsername = await this.usersService.findByUsername(inputUsername);
    if (existUsername) {
      throw new BadRequestException(this.i18n.t('auth.USERNAME_EXIST', { lang: this.lang }));
    }

    if (inputEmail) {
      const existEmail = await this.usersService.findByEmail(inputEmail);
      if (existEmail) {
        throw new BadRequestException(this.i18n.t('auth.EMAIL_EXIST', { lang: this.lang }));
      }
    } else {
      throw new BadRequestException(this.i18n.t('auth.EMAIL_REQUIRED', { lang: this.lang }));
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(inputPassword, salt);
    const activeCode = crypto.randomBytes(32).toString('hex');
    const isAdminRequest = inputRole === 'admin';
    const roleId = isAdminRequest ? 1 : 2;

    const user = await this.usersService.create({
      Username: inputUsername,
      Email: inputEmail,
      Password: hashedPassword,
      RoleId: roleId,
      IsActive: false,
      IsLocked: false,
      ActiveCode: activeCode,
      CreatedAt: new Date(),
    });

    if (isAdminRequest) {
      const superAdminEmail = process.env.EMAIL_USER || 'hoangvu222001@gmail.com';
      try {
        await this.sendEmailToAdminForApproval(superAdminEmail, user);
      } catch (err) {
        console.error('Error sending Admin notification email:', err);
      }

      return {
        success: true,
        message: this.i18n.t('auth.ADMIN_REG_SUCCESS', { lang: this.lang }),
      };
    } else {
      const backendUrl = process.env.BACKEND_URL || 'https://expressway-delta.vercel.app';
      const verifyLink = `${backendUrl}/auth/verify?code=${activeCode}`;
      try {
        await this.sendEmail(user.Email, verifyLink);
      } catch (err) {
        console.error('Error sending activation email to User:', err);
      }

      return {
        success: true,
        message: this.i18n.t('auth.USER_REG_SUCCESS', { lang: this.lang }),
      };
    }
  }

  async verify(code: string) {
    const user = await this.usersService.findByActiveCode(code);
    if (!user) {
      throw new BadRequestException(this.i18n.t('auth.INVALID_CODE', { lang: this.lang }));
    }

    user.IsActive = true;
    user.ActiveCode = null;
    await this.usersService.save(user);
    const userRoleName = user.RoleId === 1 ? 'admin' : 'user';

    const payload = { sub: user.UserId, username: user.Username, role: userRoleName };
    const accessToken = this.jwtService.sign(payload);

    return {
      success: true,
      message: this.i18n.t('auth.ACTIVATION_SUCCESS', { lang: this.lang }),
      accessToken,
      user: { id: user.UserId, username: user.Username }
    };
  }

  async activateAdminAccount(userId: number): Promise<void> {
    const user = await this.usersService.findOne(userId);

    if (!user) {
      throw new NotFoundException(
        this.i18n.t('auth.USER_NOT_FOUND', { lang: this.lang })
      );
    }

    user.IsActive = true;
    user.ActiveCode = null;
    await this.usersService.save(user);
  }

  async sendEmail(to: string, link: string) {
    await this.transporter.sendMail({
      from: `"Expressway System" <${process.env.EMAIL_USER}>`,
      to,
      subject: 'Confirm your Expressway account.',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; border: 1px solid #eee; padding: 20px;">
          <h2 style="color: #2e7d32;">Welcome to the Expressway System!</h2>
          <p>You have successfully registered an account. Please click the button below to activate it:</p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="${link}" style="background-color: #2e7d32; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px; font-weight: bold;">Activate Now</a>
          </div>
          <p style="font-size: 12px; color: #777;">If the button doesn't work, copy this link: ${link}</p>
        </div>
      `,
    });
  }

  async login(user: any) {
    const userRoleName = user.RoleId === 1 ? 'admin' : 'user';

    const payload = {
      sub: user.UserId,
      username: user.Username,
      role: userRoleName,
    };

    return {
      message: this.i18n.t('auth.LOGIN_SUCCESS', { lang: this.lang }),
      accessToken: this.jwtService.sign(payload),
      user: user
    };
  }


  private tokenBlacklist: Map<string, number> = new Map();
  async logout(token: string) {
    try {
      const decoded: any = this.jwtService.decode(token);
      const expireTime = decoded?.exp ? decoded.exp * 1000 : Date.now() + 24 * 60 * 60 * 1000;
      this.tokenBlacklist.set(token, expireTime);
      this.cleanExpiredTokens();

      return {
        success: true,
        message: this.i18n.t('auth.LOGOUT_SUCCESS', { lang: this.lang }),
      };
    } catch (error) {
      this.tokenBlacklist.set(token, Date.now() + 2 * 60 * 60 * 1000);
      return { success: true, message: 'Logged out' };
    }
  }

  isTokenBlacklisted(token: string): boolean {
    if (!this.tokenBlacklist.has(token)) return false;
    const expireTime = this.tokenBlacklist.get(token);
    if (expireTime && Date.now() > expireTime) {
      this.tokenBlacklist.delete(token);
      return false;
    }
    return true;
  }

  private cleanExpiredTokens() {
    const now = Date.now();
    for (const [token, expireTime] of this.tokenBlacklist.entries()) {
      if (now > expireTime) {
        this.tokenBlacklist.delete(token);
      }
    }
  }

  async forgotPassword(forgotPasswordDto: ForgotPasswordDto) {
    const { Email } = forgotPasswordDto;
    const user = await this.usersService.findByEmail(Email);
    if (!user) {
      throw new BadRequestException(this.i18n.t('auth.EMAIL_NOT_FOUND', { lang: this.lang }));
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    user.ResetToken = resetToken;
    await this.usersService.save(user);

    const resetLink = `${process.env.BACKEND_URL}/reset-password?token=${resetToken}`;
    await this.sendEmailForgotPassword(user.Email, resetLink);
    return {
      success: true,
      message: this.i18n.t('auth.FORGOT_PASSWORD_SUCCESS', { lang: this.lang })
    };
  }

  async resetPassword(token: string, resetPasswordDto: ResetPasswordDto) {
    const { newPassword } = resetPasswordDto;
    const user = await this.usersService.findByResetToken(token);
    if (!user) {
      throw new BadRequestException(this.i18n.t('auth.INVALID_CODE', { lang: this.lang }));
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);
    user.Password = hashedPassword;
    user.ResetToken = null;
    await this.usersService.save(user);

    return {
      success: true,
      message: this.i18n.t('auth.RESET_PASSWORD_SUCCESS', { lang: this.lang })
    };
  }

  async sendEmailForgotPassword(to: string, link: string) {
    await this.transporter.sendMail({
      from: `"Expressway System" <${process.env.EMAIL_USER}>`,
      to,
      subject: 'Reset password',
      html: `
      <div style="font-family: Arial, sans-serif; padding: 20px;">
        <h3>Password reset request</h3>
        <p>You have requested a password reset. Please click the button below:</p>
        <a href="${link}" style="background-color: #f44336; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; display: inline-block;">Reset password</a>
        <p>Unless you specifically requested this, please disregard this email.</p>
      </div>
    `,
    });
  }

  async sendEmailToAdminForApproval(adminEmail: string, newUser: any) {
    const approvalLink = `${process.env.BACKEND_URL}/auth/approve-admin/${newUser.UserId}`;
    await this.transporter.sendMail({
      from: '"Expressway System" <hoangvu222001@gmail.com>',
      to: adminEmail,
      subject: `[Permission Request] Account requesting to be Admin: ${newUser.Username}`,
      html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05);">
        
        <div style="background-color: #ffffff; padding: 25px; border-bottom: 2px solid #d32f2f;">
          <h2 style="color: #d32f2f; margin: 0; font-size: 24px; font-weight: bold; letter-spacing: 0.5px;">System Permission Request</h2>
        </div>

        <div style="padding: 30px; background-color: #ffffff; color: #333333; line-height: 1.6;">
          <p style="margin-top: 0; font-size: 15px;">Dear Supreme Admin,</p>
          <p style="font-size: 15px;">The system has detected a user wishing to register an account with <strong style="color: #000;">Admin privileges</strong>:</p>

          <table style="width: 100%; border-collapse: collapse; margin: 20px 0; background-color: #f9f9f9; border-radius: 6px; overflow: hidden;">
            <tr>
              <td style="padding: 12px 15px; font-weight: bold; width: 40%; border-bottom: 1px solid #ededed;">User ID:</td>
              <td style="padding: 12px 15px; color: #d32f2f; font-weight: bold; border-bottom: 1px solid #ededed;">${newUser.UserId}</td>
            </tr>
            <tr>
              <td style="padding: 12px 15px; font-weight: bold; border-bottom: 1px solid #ededed;">Username:</td>
              <td style="padding: 12px 15px; color: #555555; border-bottom: 1px solid #ededed;">${newUser.Username}</td>
            </tr>
            <tr>
              <td style="padding: 12px 15px; font-weight: bold; border-bottom: 1px solid #ededed;">Email contact:</td>
              <td style="padding: 12px 15px; border-bottom: 1px solid #ededed;"><a href="mailto:${newUser.Email}" style="color: #0275d8; text-decoration: none;">${newUser.Email}</a></td>
            </tr>
            <tr>
              <td style="padding: 12px 15px; font-weight: bold;">Registration Period:</td>
              <td style="padding: 12px 15px; color: #555555;">${new Date(newUser.CreatedAt).toLocaleString()}</td>
            </tr>
          </table>

          <p style="font-size: 15px; margin-bottom: 25px;">Please review the information above and click the button below to instantly approve and activate this administrator account.</p>
          
          <div style="text-align: center; margin: 35px 0;">
            <a href="${approvalLink}" 
                target="_blank" 
                style="background-color: #d32f2f; color: #ffffff; text-decoration: none; padding: 14px 35px; font-weight: bold; font-size: 16px; border-radius: 5px; display: inline-block; box-shadow: 0 4px 6px rgba(211, 47, 47, 0.25); transition: background-color 0.2s;">
                Xác Nhận & Kích Hoạt Quyền Admin
            </a>
          </div>
        </div>

        <div style="background-color: #f5f5f5; padding: 15px; text-align: center; border-top: 1px solid #e0e0e0;">
          <span style="font-size: 12px; color: #777777;">This is an automated email sent from the Capstone Expressway Backend system.</span>
        </div>
      </div>
    `,
    });
  }

  async changePassword(userId: number, dto: ChangePasswordDto) {
    const user = await this.usersService.findOne(userId);
    if (!user) {
      throw new BadRequestException(this.i18n.t('auth.USER_NOT_FOUND', { lang: this.lang }));
    }

    const isMatch = await bcrypt.compare(dto.oldPassword, user.Password);
    if (!isMatch) {
      throw new BadRequestException(this.i18n.t('auth.OLD_PASSWORD_INCORRECT', { lang: this.lang }));
    }

    if (dto.oldPassword === dto.newPassword) {
      throw new BadRequestException(this.i18n.t('auth.PASSWORD_SAME', { lang: this.lang }));
    }

    const salt = await bcrypt.genSalt(10);
    const hashedNewPassword = await bcrypt.hash(dto.newPassword, salt);
    await this.usersService.updatePassword(userId, hashedNewPassword);

    return {
      success: true,
      message: this.i18n.t('auth.CHANGE_PASSWORD_SUCCESS', { lang: this.lang }),
    };
  }
}