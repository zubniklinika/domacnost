import {
  Archive, Armchair, Baby, Bath, BedDouble, Bike, BookOpen, Box, Briefcase, Camera, Car, CookingPot,
  Cpu, DoorOpen, Droplets, Dumbbell, Fan, Flame, Flower2, Gem, Home, Lamp, Laptop, Layers, Lightbulb, Lock,
  Package, Plug, Shirt, ShieldCheck, ShowerHead, Shovel, Sofa, Speaker, Sprout, Sun, Tent, Thermometer,
  Trees, Tv, Utensils, Waves, WashingMachine, Wind, Wrench, Zap, Sparkles, Tractor, Car as Garage,
  type LucideIcon,
} from 'lucide-react';

/** Výběr ikon pro místnosti a kategorie (uložen je pouze název). */
export const ICONS: Record<string, LucideIcon> = {
  home: Home, sofa: Sofa, utensils: Utensils, cookingPot: CookingPot, bed: BedDouble, baby: Baby,
  briefcase: Briefcase, bath: Bath, shower: ShowerHead, door: DoorOpen, shirt: Shirt, wrench: Wrench,
  car: Car, garage: Garage, trees: Trees, sun: Sun, waves: Waves, flame: Flame, droplets: Droplets,
  box: Box, package: Package, laptop: Laptop, washing: WashingMachine, lamp: Lamp, lightbulb: Lightbulb,
  tv: Tv, speaker: Speaker, dumbbell: Dumbbell, bike: Bike, shovel: Shovel, tractor: Tractor,
  thermometer: Thermometer, fan: Fan, wind: Wind, zap: Zap, plug: Plug, shield: ShieldCheck, lock: Lock,
  camera: Camera, tent: Tent, flower: Flower2, sprout: Sprout, gem: Gem, sparkles: Sparkles,
  armchair: Armchair, cpu: Cpu, book: BookOpen, archive: Archive, layers: Layers,
};

export function Icon({ name, className, size = 18 }: { name?: string; className?: string; size?: number }) {
  const C = (name && ICONS[name]) || Package;
  return <C className={className} size={size} strokeWidth={1.9} />;
}
