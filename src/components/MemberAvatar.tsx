import type { Member } from '../types';

interface MemberAvatarProps {
  member: Member;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-6 w-6 text-[9.5px]',
  md: 'h-8 w-8 text-[11px]',
  lg: 'h-10 w-10 text-xs',
};

export function MemberAvatar({ member, size = 'sm', className = '' }: MemberAvatarProps) {
  return (
    <span
      title={member.name}
      aria-label={member.name}
      role="img"
      className={`grid shrink-0 place-items-center rounded-full font-bold text-white shadow-sm ring-2 ring-surface ${SIZES[size]} ${className}`}
      style={{ backgroundColor: member.color }}
    >
      {member.initials}
    </span>
  );
}
