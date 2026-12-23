import { name } from "../../site.ts";

export default function StartPage() {
  return <h1 className="text-4xl font-semibold tracking-tight wrap-anywhere sm:text-5xl"><bdi>{name}</bdi></h1>;
}
