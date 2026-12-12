import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import User from '../models/User.js';
import { validatePassword } from '../utils/passwordPolicy.js';

const allowedRoles = ['member', 'donor', 'receiver', 'volunteer', 'community'];

function createSession(user) {
  const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: '7d' });
  return {
    token,
    user: { id: user.id, name: user.name, email: user.email, role: user.role || 'member', status: user.status || 'active' },
  };
}

export async function register(req, res, next) {
  try {
    const { name, email, password, role, acceptTerms } = req.body;
    if (!name?.trim() || !email?.trim() || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required.' });
    }
    const assignedRole = role && allowedRoles.includes(role) ? role : 'member';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return res.status(400).json({ message: 'Enter a valid email address.' });
    const passwordError = validatePassword(password);
    if (passwordError) return res.status(400).json({ message: passwordError });
    if (acceptTerms !== true) return res.status(400).json({ message: 'You must accept the Terms of Service to create an account.' });
    const normalizedEmail = email.trim().toLowerCase();
    if (await User.exists({ email: normalizedEmail })) return res.status(409).json({ message: 'An account with this email already exists.' });
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      role: assignedRole,
      passwordHash: await bcrypt.hash(password, 12),
      termsAcceptedAt: new Date(),
    });
    res.status(201).json(createSession(user));
  } catch (error) { next(error); }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: 'Email and password are required.' });
    const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash');
    if (!user?.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ message: 'Email or password is incorrect.' });
    }
    if (user.status === 'suspended') {
      return res.status(403).json({ message: 'This account has been suspended by an administrator. Please contact support.' });
    }
    res.json(createSession(user));
  } catch (error) { next(error); }
}

export async function googleLogin(req, res, next) {
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) return res.status(503).json({ message: 'Google sign-in is not configured yet. Set GOOGLE_CLIENT_ID in server/.env.' });
    const { credential, role, acceptTerms } = req.body;
    if (!credential) return res.status(400).json({ message: 'Google credential is required.' });
    const googleClient = new OAuth2Client(clientId);
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: clientId });
    const profile = ticket.getPayload();
    if (!profile?.email || !profile.email_verified) return res.status(401).json({ message: 'Google could not verify this email address.' });

    let user = await User.findOne({ email: profile.email.toLowerCase() });
    if (!user) {
      // Create new community member account directly
      const assignedRole = role && allowedRoles.includes(role) ? role : 'member';
      user = await User.create({
        name: profile.name?.trim() || profile.email.split('@')[0],
        email: profile.email.toLowerCase(),
        googleId: profile.sub,
        role: assignedRole,
        ...(acceptTerms === true ? { termsAcceptedAt: new Date() } : {}),
      });
    } else if (!user.googleId) {
      // Existing user: link their Google ID
      user.googleId = profile.sub;
      await user.save();
    }
    if (user.status === 'suspended') {
      return res.status(403).json({ message: 'This account has been suspended by an administrator. Please contact support.' });
    }
    res.json(createSession(user));
  } catch (error) { next(error); }
}

export function currentUser(req, res) {
  res.json({ user: { id: req.user.id, name: req.user.name, email: req.user.email, role: req.user.role, status: req.user.status || 'active' } });
}

export async function resetPassword(req, res, next) {
  try {
    const { email, password } = req.body;
    if (!email?.trim() || !password) {
      return res.status(400).json({ message: 'Email and new password are required.' });
    }
    const passwordError = validatePassword(password);
    if (passwordError) {
      return res.status(400).json({ message: passwordError });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(404).json({ message: 'No account found with this email address.' });
    }
    user.passwordHash = await bcrypt.hash(password, 12);
    await user.save();
    res.json({ message: 'Password reset successful. Please sign in with your new password.' });
  } catch (error) { next(error); }
}
