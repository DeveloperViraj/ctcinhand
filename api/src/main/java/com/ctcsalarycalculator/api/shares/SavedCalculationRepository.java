package com.ctcsalarycalculator.api.shares;

import org.springframework.data.jpa.repository.JpaRepository;

public interface SavedCalculationRepository extends JpaRepository<SavedCalculation, String> {}
