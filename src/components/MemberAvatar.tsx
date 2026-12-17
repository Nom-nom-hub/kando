import type { Member } from '../types';
import { readableAvatarStyle } from '../lib/labels';

interface MemberAvatarProps {
  member: Member;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-6 w-6 text-[11px]',
  md: 'h-8 w-8 text-[12px]',
  lg: 'h-10 w-10 text-[13px]',
};

export function MemberAvatar({ member, size = 'sm', className = '' }: MemberAvatarProps) {
  return (
    <span
      title={member.name}
      aria-label={member.name}
      role="img"
      className={`grid shrink-0 place-items-center rounded-full font-bold shadow-sm ring-2 ring-surface ${SIZES[size]} ${className}`}
      style={readableAvatarStyle(member.color)}
    >
      {member.initials}
    </span>
  );
}
